// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IAggregatorV3, StrataOracle} from "./lib/StrataOracle.sol";

/// @title StrataTranche
/// @notice Splits one tokenized stock into a Senior tranche (fixed USD coupon, paid
///         first) and a Junior tranche (everything above it, leveraged). Fully
///         collateralized: senior payout + junior payout == stock tokens in the epoch.
/// @dev Receipts are ERC-1155: id = epoch*2 (senior), epoch*2+1 (junior). They are
///      transferable, so tranches can trade before settlement.
contract StrataTranche is ERC1155, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 internal constant WAD = 1e18;

    struct Epoch {
        uint256 senior;      // stock tokens deposited by seniors
        uint256 junior;      // stock tokens deposited by juniors
        uint256 p0;          // WAD price at start
        uint256 pT;          // WAD price at settlement
        uint256 coupon;      // WAD APR locked at start
        uint256 seniorOut;   // stock tokens owed to all seniors
        uint64 start;
        uint64 expiry;
        bool settled;
    }

    IERC20 public immutable stock;
    IAggregatorV3 public immutable feed;
    string public symbol;

    uint256 public uMax = 0.75e18;
    uint256 public couponBase = 0.05e18;   // APR at zero senior share
    uint256 public couponSlope = 0.075e18; // added at full senior share
    uint256 public duration = 7 days;
    uint256 public maxAge = 26 hours;
    uint256 public epochCap = type(uint256).max;
    uint256 public constant UNWIND_DELAY = 14 days;

    uint256 public currentEpoch;           // epoch accepting deposits
    mapping(uint256 => Epoch) public epochs;

    event Deposited(address indexed user, uint256 indexed epoch, bool senior, uint256 amount);
    event Withdrawn(address indexed user, uint256 indexed epoch, bool senior, uint256 amount);
    event EpochStarted(uint256 indexed epoch, uint256 p0, uint256 coupon, uint256 seniorShare, uint64 expiry);
    event EpochSettled(uint256 indexed epoch, uint256 pT, uint256 seniorOut, uint256 juniorOut);
    event Redeemed(address indexed user, uint256 indexed epoch, bool senior, uint256 burned, uint256 paid);
    event ParamsSet(uint256 uMax, uint256 couponBase, uint256 couponSlope, uint256 duration, uint256 maxAge, uint256 cap);

    error EpochLive();
    error TooMuchSenior();
    error NotStarted();
    error NotExpired();
    error AlreadySettled();
    error NotSettled();
    error CapReached();
    error Empty();

    constructor(IERC20 stock_, IAggregatorV3 feed_, string memory symbol_, string memory uri_, address owner_)
        ERC1155(uri_) Ownable(owner_)
    {
        stock = stock_;
        feed = feed_;
        symbol = symbol_;
    }

    // ------------------------------------------------------------------ views
    function seniorId(uint256 e) public pure returns (uint256) { return e * 2; }
    function juniorId(uint256 e) public pure returns (uint256) { return e * 2 + 1; }

    function couponFor(uint256 senior, uint256 junior) public view returns (uint256) {
        uint256 total = senior + junior;
        if (total == 0) return couponBase;
        uint256 x = Math.mulDiv(senior, WAD, total) * WAD / uMax; // u / uMax
        return couponBase + Math.mulDiv(couponSlope, x * x / WAD, WAD);
    }

    /// @notice Senior payout in stock tokens for given totals and settlement price.
    function seniorPayout(Epoch memory ep, uint256 pT) public pure returns (uint256) {
        uint256 accrual = WAD + Math.mulDiv(ep.coupon, ep.expiry - ep.start, 365 days);
        uint256 claim = Math.mulDiv(Math.mulDiv(ep.senior, ep.p0, pT), accrual, WAD);
        return Math.min(claim, ep.senior + ep.junior);
    }

    // ---------------------------------------------------------------- deposits
    function deposit(bool senior, uint256 amount) external nonReentrant {
        if (amount == 0) revert Empty();
        uint256 e = currentEpoch;
        Epoch storage ep = epochs[e];
        if (ep.senior + ep.junior + amount > epochCap) revert CapReached();
        stock.safeTransferFrom(msg.sender, address(this), amount);
        if (senior) {
            ep.senior += amount;
            if (ep.senior * WAD > uMax * (ep.senior + ep.junior)) revert TooMuchSenior();
            _mint(msg.sender, seniorId(e), amount, "");
        } else {
            ep.junior += amount;
            _mint(msg.sender, juniorId(e), amount, "");
        }
        emit Deposited(msg.sender, e, senior, amount);
    }

    /// @notice Leave before the epoch starts.
    function withdraw(bool senior, uint256 amount) external nonReentrant {
        uint256 e = currentEpoch;
        Epoch storage ep = epochs[e];
        if (senior) {
            _burn(msg.sender, seniorId(e), amount);
            ep.senior -= amount;
        } else {
            _burn(msg.sender, juniorId(e), amount);
            ep.junior -= amount;
            if (ep.senior * WAD > uMax * (ep.senior + ep.junior)) revert TooMuchSenior();
        }
        stock.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, e, senior, amount);
    }

    // ----------------------------------------------------------------- lifecycle
    /// @notice Lock the pending epoch at the live oracle price. Anyone can call.
    function startEpoch() external {
        uint256 e = currentEpoch;
        if (e > 0 && !epochs[e - 1].settled) revert EpochLive();
        Epoch storage ep = epochs[e];
        if (ep.senior == 0 || ep.junior == 0) revert Empty();
        (uint256 p0,) = StrataOracle.spot(feed, maxAge);
        ep.p0 = p0;
        ep.coupon = couponFor(ep.senior, ep.junior);
        ep.start = uint64(block.timestamp);
        ep.expiry = uint64(block.timestamp + duration);
        currentEpoch = e + 1;
        emit EpochStarted(e, p0, ep.coupon, Math.mulDiv(ep.senior, WAD, ep.senior + ep.junior), ep.expiry);
    }

    /// @notice Settle with the first Chainlink round at or after expiry. Anyone can call.
    function settle(uint256 e, uint80 roundId) external {
        Epoch storage ep = epochs[e];
        if (ep.start == 0) revert NotStarted();
        if (ep.settled) revert AlreadySettled();
        if (block.timestamp < ep.expiry) revert NotExpired();
        _settle(e, StrataOracle.settlement(feed, roundId, ep.expiry));
    }

    /// @notice If the feed never publishes after expiry, unwind at the start price.
    function emergencyUnwind(uint256 e) external {
        Epoch storage ep = epochs[e];
        if (ep.start == 0) revert NotStarted();
        if (ep.settled) revert AlreadySettled();
        if (block.timestamp < ep.expiry + UNWIND_DELAY) revert NotExpired();
        _settle(e, ep.p0);
    }

    function _settle(uint256 e, uint256 pT) internal {
        Epoch storage ep = epochs[e];
        ep.pT = pT;
        ep.seniorOut = seniorPayout(ep, pT);
        ep.settled = true;
        emit EpochSettled(e, pT, ep.seniorOut, ep.senior + ep.junior - ep.seniorOut);
    }

    /// @notice Burn tranche receipts for stock tokens.
    function redeem(uint256 e, bool senior, uint256 amount) external nonReentrant returns (uint256 paid) {
        Epoch storage ep = epochs[e];
        if (!ep.settled) revert NotSettled();
        if (senior) {
            paid = Math.mulDiv(amount, ep.seniorOut, ep.senior);
            _burn(msg.sender, seniorId(e), amount);
        } else {
            paid = Math.mulDiv(amount, ep.senior + ep.junior - ep.seniorOut, ep.junior);
            _burn(msg.sender, juniorId(e), amount);
        }
        stock.safeTransfer(msg.sender, paid);
        emit Redeemed(msg.sender, e, senior, amount, paid);
    }

    // -------------------------------------------------------------------- admin
    function setParams(uint256 uMax_, uint256 base_, uint256 slope_, uint256 duration_, uint256 maxAge_, uint256 cap_)
        external onlyOwner
    {
        require(uMax_ > 0 && uMax_ < WAD && duration_ >= 1 hours, "bad params");
        uMax = uMax_; couponBase = base_; couponSlope = slope_;
        duration = duration_; maxAge = maxAge_; epochCap = cap_;
        emit ParamsSet(uMax_, base_, slope_, duration_, maxAge_, cap_);
    }
}
