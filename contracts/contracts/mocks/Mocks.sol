// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {StrataBS} from "../lib/StrataBS.sol";
import {SD59x18 as SD} from "@prb/math/src/SD59x18.sol";

contract MockERC20 is ERC20 {
    uint8 private immutable _d;
    constructor(string memory n, string memory s, uint8 d) ERC20(n, s) { _d = d; }
    function decimals() public view override returns (uint8) { return _d; }
    function mint(address to, uint256 a) external { _mint(to, a); }
}

contract MockFeed {
    struct R { int256 answer; uint256 updatedAt; }
    uint80 public constant PHASE = uint80(1) << 64;
    uint64 public count;
    mapping(uint80 => R) public rounds;
    function decimals() external pure returns (uint8) { return 8; }
    function push(int256 answer, uint256 updatedAt) external returns (uint80 id) {
        count++; id = PHASE | count; rounds[id] = R(answer, updatedAt);
    }
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        uint80 id = PHASE | count; R memory r = rounds[id];
        return (id, r.answer, r.updatedAt, r.updatedAt, id);
    }
    function getRoundData(uint80 id) external view returns (uint80, int256, uint256, uint256, uint80) {
        R memory r = rounds[id]; require(r.updatedAt != 0, "no round");
        return (id, r.answer, r.updatedAt, r.updatedAt, id);
    }
}

contract BSHarness {
    function call(int256 k, int256 s, uint256 t, int256 r) external pure returns (int256) { return StrataBS.call(k, s, t, r); }
    function cdf(int256 x) external pure returns (int256) { return StrataBS.cdf(__sd(x)).unwrap(); }
    function __sd(int256 x) private pure returns (SD) { return SD.wrap(x); }
}

import {IAggregatorV3, StrataOracle} from "../lib/StrataOracle.sol";

contract OracleHarness {
    function spot(IAggregatorV3 feed, uint256 maxAge) external view returns (uint256 p, uint256 upd) { return StrataOracle.spot(feed, maxAge); }
    function settlement(IAggregatorV3 feed, uint80 id, uint256 expiry) external view returns (uint256) { return StrataOracle.settlement(feed, id, expiry); }
}
