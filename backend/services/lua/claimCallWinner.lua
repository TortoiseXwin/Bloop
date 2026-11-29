-- claimCallWinner.lua
-- Atomically claims the winner slot for a simultaneous ring-group call.
-- Exactly one earner wins across any number of concurrent Node.js instances
-- because Redis executes Lua scripts single-threadedly.

-- KEYS[1] matchmaking:call:{callId}:winner
-- KEYS[2] matchmaking:earner:active:{claimingEarnerId}
-- ARGV[1] claimingEarnerId  (string)
-- ARGV[2] winner key TTL   (30 seconds)
-- ARGV[3] active call TTL
-- ARGV[4] callId

-- Returns: 1 = this earner won, 0 = another earner already won or reservation expired

local winner_key = KEYS[1]
local active_key = KEYS[2]
local earner_id = ARGV[1]
local winner_ttl = tonumber(ARGV[2])
local active_ttl = tonumber(ARGV[3])
local call_id   = ARGV[4]

-- SET NX: succeeds only for the very first caller across all server instances
local claimed = redis.call('SET', winner_key, earner_id, 'NX', 'EX', winner_ttl)

if claimed == false then
    return 0
end

-- Only promote if the active key still holds our reservation (value ends with ":callId").
-- If it expired and was re-reserved by another payer, do not overwrite their reservation.
-- The winner key was just set by us, so on every failure below it is released again; a stranded
-- winner key would make this earner look like a duplicate winner and block every other earner in the ring.
local current = redis.call('GET', active_key)
if current == nil or current == false then
    redis.call('DEL', winner_key)
    return 0
end
local expected_suffix = ':' .. call_id
if string.sub(current, -string.len(expected_suffix)) ~= expected_suffix then
    redis.call('DEL', winner_key)
    return 0
end

redis.call('SET', active_key, call_id, 'EX', active_ttl)

return 1