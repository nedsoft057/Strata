// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721Enumerable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IAggregatorV3, StrataOracle} from "./lib/StrataOracle.sol";
import {StrataBS} from "./lib/StrataBS.sol";

/// @title StrataMarket
/// @notice Protected Notes (buyer side) and Autocall Yield (writer side) for one stock.
///         Writers deposit stock and sell fully covered calls. Note buyers deposit USDC,
///         keep a floor, and spend the rest on those calls, priced by onchain
///         Black-Scholes with a utilization-based implied vol.
///         Invariant per epoch: notes' payouts + writers' payouts + fees ==
///         USDC deposited + stock deposited.
contract StrataMarket is ERC721Enumerable, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 internal constant WAD = 1e18;

    struct Epoch {
        uint256 writerTokens;   // stock deposited by writers
        uint256 lockedTokens;   // stock locked behind sold calls
        uint256 premium;        // USDC owed to writers (after fee)
        uint256 paidTokens;     // stock owed to notes after settlement
        uint256 p0;
        uint256 pT;
        uint64 start;
        uint64 expiry;
        bool settled;
        bool finalized;         // every note processed, writers can claim
        uint32 processed;
    }

    struct Note {
        uint64 epoch;
        uint256 floor;          // USDC returned no matter what
        uint256 tokens;         // call notional in stock tokens
        uint256 strike;         // WAD price
        uint256 deposit;        // USDC paid in
    }

    struct Quote {
        uint256 sigma;
        uint256 callPrice;      // per $1 of spot, WAD
        uint256 participation;  // WAD
        uint256 tokens;         // collateral to lock
        uint256 available;
    }

    IERC20 public immutable stock;
    IERC20 public immutable usdc;
    IAggregatorV3 public immutable feed;
    uint256 internal immutable stockScale; // 10**decimals
    uint256 internal immutable usdcToWad;   // 10**(18-usdcDecimals)

    address public treasury;
    uint256 public sigmaBase = 0.5e18;
    uint256 public volMarkup = 0.6e18;
    uint256 public fee = 0.05e18;
    int256 public riskFree = 0.045e18;
    uint256 public barrier = 1.05e18;
    uint256 public duration = 7 days;
    uint256 public maxAge = 26 hours;
    uint256 public minTauLeft = 1 days;
    uint256 public minFloor = 0.90e18;
    uint256 public maxFloor = 0.99e18;
    uint256 public maxStrike = 1.5e18;
    uint256 public maxParticipation = 5e18;
    uint256 public writerCap = type(uint256).max;

    uint256 public currentEpoch;            // epoch taking writer deposits
    uint256 public nextNoteId = 1;
    mapping(uint256 => Epoch) public epochs;
    mapping(uint256 => mapping(address => uint256)) public writerDeposit;
    mapping(uint256 => Note) public notes;
    mapping(uint256 => uint256[]) internal epochNotes;

    event WriterDeposited(address indexed user, uint256 indexed epoch, uint256 amount);
    event WriterWithdrawn(address indexed user, uint256 indexed epoch, uint256 amount);
    event EpochStarted(uint256 indexed epoch, uint256 p0, uint256 writerTokens, uint64 expiry);
    event NoteBought(address indexed buyer, uint256 indexed noteId, uint256 indexed epoch, uint256 deposit,
        uint256 floor, uint256 strike, uint256 tokens, uint256 sigma, uint256 participation);
    event EpochSettled(uint256 indexed epoch, uint256 pT, bool autocalled);
    event EpochFinalized(uint256 indexed epoch, uint256 paidTokens);
    event NoteClaimed(uint256 indexed noteId, address indexed to, uint256 usdcOut, uint256 tokensOut);
    event WriterClaimed(address indexed user, uint256 indexed epoch, uint256 tokensOut, uint256 usdcOut, bool rolled);

    error NoLiveEpoch();
    error TooLate();
    error BadTerms();
    error NotEnoughCollateral();
    error Slippage();
    error EpochLive();
    error NotExpired();
    error NotSettled();
    error NotFinalized();
    error Autocalled();
    error Empty();
    error CapReached();

    constructor(
        IERC20 stock_, IERC20 usdc_, IAggregatorV3 feed_, address treasury_, address owner_,
        string memory name_, string memory symbol_
    ) ERC721(name_, symbol_) Ownable(owner_) {
        stock = stock_;
        usdc = usdc_;
        feed = feed_;
        treasury = treasury_;
        stockScale = 10 ** IERC20Metadata(address(stock_)).decimals();
        usdcToWad = 10 ** (18 - IERC20Metadata(address(usdc_)).decimals());
    }

    // ------------------------------------------------------------------- views
    function liveEpoch() public view returns (uint256 e, bool ok) {
        if (currentEpoch == 0) return (0, false);
        e = currentEpoch - 1;
        Epoch storage ep = epochs[e];
        ok = ep.start != 0 && !ep.settled;
    }

    function impliedVol(uint256 util) public view returns (uint256) {
        return sigmaBase + Math.mulDiv(Math.mulDiv(sigmaBase, volMarkup, WAD), Math.mulDiv(util, util, WAD), WAD);
    }

    /// @notice Price a note. Implied vol uses utilization after the trade.
    function quote(uint256 usdcIn, uint256 floorFrac, uint256 strikeFrac) public view returns (Quote memory q) {
        (uint256 e, bool ok) = liveEpoch();
        if (!ok) revert NoLiveEpoch();
        Epoch storage ep = epochs[e];
        if (block.timestamp + minTauLeft > ep.expiry) revert TooLate();
        if (floorFrac < minFloor || floorFrac > maxFloor || strikeFrac < WAD || strikeFrac > maxStrike) revert BadTerms();
        (uint256 spot,) = StrataOracle.spot(feed, maxAge);
        uint256 tau = ep.expiry - block.timestamp;
        q.available = ep.writerTokens - ep.lockedTokens;
        if (ep.writerTokens == 0) revert NotEnoughCollateral();
        uint256 util = Math.mulDiv(ep.lockedTokens, WAD, ep.writerTokens);
        for (uint256 i = 0; i < 2; i++) {
            q.sigma = impliedVol(util);
            q.callPrice = uint256(StrataBS.call(int256(strikeFrac), int256(q.sigma), tau, riskFree));
            if (q.callPrice == 0) revert BadTerms();
            q.participation = Math.min(Math.mulDiv(WAD - floorFrac, WAD, q.callPrice), maxParticipation);
            uint256 notionalWad = Math.mulDiv(usdcIn * usdcToWad, q.participation, WAD);
            q.tokens = Math.mulDiv(notionalWad, stockScale, spot);
            util = Math.min(WAD, Math.mulDiv(ep.lockedTokens + q.tokens, WAD, ep.writerTokens));
        }
    }

    function notePayout(uint256 noteId) public view returns (uint256 usdcOut, uint256 tokensOut) {
        Note memory n = notes[noteId];
        Epoch storage ep = epochs[n.epoch];
        if (!ep.settled) revert NotSettled();
        usdcOut = n.floor;
        if (ep.pT > n.strike) tokensOut = Math.mulDiv(n.tokens, ep.pT - n.strike, ep.pT);
    }

    function isAutocalled(uint256 e) public view returns (bool) {
        Epoch storage ep = epochs[e];
        return ep.settled && ep.pT * WAD >= ep.p0 * barrier;
    }

    function epochNoteCount(uint256 e) external view returns (uint256) { return epochNotes[e].length; }

    // ---------------------------------------------------------------- writers
    function depositWriter(uint256 amount) external nonReentrant {
        if (amount == 0) revert Empty();
        _depositWriter(msg.sender, amount);
        stock.safeTransferFrom(msg.sender, address(this), amount);
    }

    function _depositWriter(address user, uint256 amount) internal {
        uint256 e = currentEpoch;
        if (epochs[e].writerTokens + amount > writerCap) revert CapReached();
        epochs[e].writerTokens += amount;
        writerDeposit[e][user] += amount;
        emit WriterDeposited(user, e, amount);
    }

    function withdrawWriter(uint256 amount) external nonReentrant {
        uint256 e = currentEpoch;
        writerDeposit[e][msg.sender] -= amount;
        epochs[e].writerTokens -= amount;
        stock.safeTransfer(msg.sender, amount);
        emit WriterWithdrawn(msg.sender, e, amount);
    }

    /// @notice Claim a settled epoch. If `roll` and the epoch was not autocalled, the
    ///         stock goes straight into the next epoch and only premium is paid out.
    function claimWriter(uint256 e, bool roll) external nonReentrant returns (uint256 tokensOut, uint256 usdcOut) {
        Epoch storage ep = epochs[e];
        if (!ep.finalized) revert NotFinalized();
        uint256 dep = writerDeposit[e][msg.sender];
        if (dep == 0) revert Empty();
        writerDeposit[e][msg.sender] = 0;
        tokensOut = Math.mulDiv(dep, ep.writerTokens - ep.paidTokens, ep.writerTokens);
        usdcOut = Math.mulDiv(dep, ep.premium, ep.writerTokens);
        if (roll) {
            if (isAutocalled(e)) revert Autocalled();
            _depositWriter(msg.sender, tokensOut);
        } else {
            stock.safeTransfer(msg.sender, tokensOut);
        }
        usdc.safeTransfer(msg.sender, usdcOut);
        emit WriterClaimed(msg.sender, e, tokensOut, usdcOut, roll);
    }

    // ------------------------------------------------------------------ notes
    function buyNote(uint256 usdcIn, uint256 floorFrac, uint256 strikeFrac, uint256 minParticipation)
        external nonReentrant returns (uint256 noteId)
    {
        if (usdcIn == 0) revert Empty();
        Quote memory q = quote(usdcIn, floorFrac, strikeFrac);
        if (q.participation < minParticipation) revert Slippage();
        if (q.tokens > q.available || q.tokens == 0) revert NotEnoughCollateral();
        (uint256 e,) = liveEpoch();
        Epoch storage ep = epochs[e];
        (uint256 spot,) = StrataOracle.spot(feed, maxAge);

        uint256 floorUsdc = Math.mulDiv(usdcIn, floorFrac, WAD);
        uint256 premium = usdcIn - floorUsdc;
        uint256 feeAmt = Math.mulDiv(premium, fee, WAD);
        ep.lockedTokens += q.tokens;
        ep.premium += premium - feeAmt;

        noteId = nextNoteId++;
        notes[noteId] = Note(uint64(e), floorUsdc, q.tokens, Math.mulDiv(spot, strikeFrac, WAD), usdcIn);
        epochNotes[e].push(noteId);

        usdc.safeTransferFrom(msg.sender, address(this), usdcIn);
        if (feeAmt > 0) usdc.safeTransfer(treasury, feeAmt);
        _mint(msg.sender, noteId);
        emit NoteBought(msg.sender, noteId, e, usdcIn, floorUsdc, notes[noteId].strike, q.tokens, q.sigma, q.participation);
    }

    function claimNote(uint256 noteId) external nonReentrant returns (uint256 usdcOut, uint256 tokensOut) {
        address owner_ = _requireOwned(noteId);
        require(_isAuthorized(owner_, msg.sender, noteId), "not owner");
        (usdcOut, tokensOut) = notePayout(noteId);
        _burn(noteId); // note record stays so processNotes always sees it
        usdc.safeTransfer(owner_, usdcOut);
        if (tokensOut > 0) stock.safeTransfer(owner_, tokensOut);
        emit NoteClaimed(noteId, owner_, usdcOut, tokensOut);
    }

    // -------------------------------------------------------------- lifecycle
    function startEpoch() external {
        uint256 e = currentEpoch;
        if (e > 0 && !epochs[e - 1].finalized) revert EpochLive();
        Epoch storage ep = epochs[e];
        if (ep.writerTokens == 0) revert Empty();
        (ep.p0,) = StrataOracle.spot(feed, maxAge);
        ep.start = uint64(block.timestamp);
        ep.expiry = uint64(block.timestamp + duration);
        currentEpoch = e + 1;
        emit EpochStarted(e, ep.p0, ep.writerTokens, ep.expiry);
    }

    function settle(uint256 e, uint80 roundId) external {
        Epoch storage ep = epochs[e];
        if (ep.start == 0 || ep.settled) revert NotSettled();
        if (block.timestamp < ep.expiry) revert NotExpired();
        ep.pT = StrataOracle.settlement(feed, roundId, ep.expiry);
        ep.settled = true;
        emit EpochSettled(e, ep.pT, isAutocalled(e));
    }

    function emergencyUnwind(uint256 e) external {
        Epoch storage ep = epochs[e];
        if (ep.start == 0 || ep.settled) revert NotSettled();
        if (block.timestamp < ep.expiry + 14 days) revert NotExpired();
        ep.pT = ep.p0;
        ep.settled = true;
        emit EpochSettled(e, ep.pT, false);
    }

    /// @notice Sum what notes are owed so writers can claim. Batched, anyone can call.
    function processNotes(uint256 e, uint256 maxCount) external {
        Epoch storage ep = epochs[e];
        if (!ep.settled) revert NotSettled();
        uint256[] storage ids = epochNotes[e];
        uint256 i = ep.processed;
        uint256 end = Math.min(ids.length, i + maxCount);
        uint256 paid = ep.paidTokens;
        for (; i < end; i++) {
            Note storage n = notes[ids[i]];
            if (ep.pT > n.strike) paid += Math.mulDiv(n.tokens, ep.pT - n.strike, ep.pT);
        }
        ep.paidTokens = paid;
        ep.processed = uint32(i);
        if (i == ids.length && !ep.finalized) {
            ep.finalized = true;
            emit EpochFinalized(e, paid);
        }
    }

    // ------------------------------------------------------------------ admin
    function setPricing(uint256 sigmaBase_, uint256 markup_, uint256 fee_, int256 riskFree_, uint256 barrier_)
        external onlyOwner
    {
        require(sigmaBase_ >= 0.05e18 && sigmaBase_ <= 3e18 && fee_ <= 0.2e18 && barrier_ >= WAD, "bad pricing");
        sigmaBase = sigmaBase_; volMarkup = markup_; fee = fee_; riskFree = riskFree_; barrier = barrier_;
    }

    function setLimits(
        uint256 duration_, uint256 maxAge_, uint256 minTauLeft_, uint256 minFloor_, uint256 maxFloor_,
        uint256 maxStrike_, uint256 maxParticipation_, uint256 writerCap_
    ) external onlyOwner {
        require(minFloor_ <= maxFloor_ && maxFloor_ < WAD && maxStrike_ >= WAD && duration_ > minTauLeft_, "bad limits");
        duration = duration_; maxAge = maxAge_; minTauLeft = minTauLeft_; minFloor = minFloor_;
        maxFloor = maxFloor_; maxStrike = maxStrike_; maxParticipation = maxParticipation_; writerCap = writerCap_;
    }

    function setTreasury(address t) external onlyOwner { treasury = t; }

    /// @notice Note ids owned by `owner`, for the positions screen.
    function notesOf(address owner_) external view returns (uint256[] memory ids) {
        uint256 n = balanceOf(owner_);
        ids = new uint256[](n);
        for (uint256 i = 0; i < n; i++) ids[i] = tokenOfOwnerByIndex(owner_, i);
    }
}
