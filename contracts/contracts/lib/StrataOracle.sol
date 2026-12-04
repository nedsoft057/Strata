// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IAggregatorV3 {
    function decimals() external view returns (uint8);
    function latestRoundData()
        external view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
    function getRoundData(uint80 roundId)
        external view returns (uint80, int256 answer, uint256 startedAt, uint256 updatedAt, uint80);
}

/// @title StrataOracle
/// @notice Reads Chainlink stock feeds and returns WAD (1e18) prices.
library StrataOracle {
    error StalePrice(uint256 updatedAt);
    error BadPrice();
    error NotSettlementRound();

    function _scale(IAggregatorV3 feed, int256 answer) private view returns (uint256) {
        if (answer <= 0) revert BadPrice();
        return uint256(answer) * 10 ** (18 - feed.decimals());
    }

    /// @notice Latest price, reverting if older than maxAge.
    function spot(IAggregatorV3 feed, uint256 maxAge) internal view returns (uint256 price, uint256 updatedAt) {
        (, int256 answer,, uint256 upd,) = feed.latestRoundData();
        if (block.timestamp - upd > maxAge) revert StalePrice(upd);
        return (_scale(feed, answer), upd);
    }

    /// @notice Price of the first round published at or after `expiry`.
    /// @dev The caller names the round; we prove it is the first one by checking the
    ///      previous round in the same phase was published before expiry. Nobody can
    ///      pick a later, more convenient round.
    function settlement(IAggregatorV3 feed, uint80 roundId, uint256 expiry) internal view returns (uint256) {
        (, int256 answer,, uint256 upd,) = feed.getRoundData(roundId);
        if (upd < expiry) revert NotSettlementRound();
        uint64 aggRound = uint64(roundId);
        if (aggRound > 1) {
            (,,, uint256 prevUpd,) = feed.getRoundData(roundId - 1);
            if (prevUpd >= expiry) revert NotSettlementRound();
        }
        return _scale(feed, answer);
    }
}
