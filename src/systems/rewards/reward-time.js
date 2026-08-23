import {
    DAILY_BASE_REWARDS,
    MAX_WEEKLY_MULTIPLIER,
    REWARD_TIME_ZONE,
} from './reward-config.js';

const DELHI_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
    timeZone: REWARD_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MILLISECONDS_PER_DAY = 86_400_000;

function toDate(value) {
    const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    if (!Number.isFinite(date.getTime())) throw new TypeError('A valid date is required.');
    return date;
}

export function getDelhiDayKey(value = new Date()) {
    const parts = DELHI_DATE_FORMATTER.formatToParts(toDate(value));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

export function dayKeyToOrdinal(dayKey) {
    const match = DAY_KEY_PATTERN.exec(String(dayKey));
    if (!match) throw new TypeError(`Invalid day key: ${dayKey}`);
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const timestamp = Date.UTC(year, month - 1, day);
    const date = new Date(timestamp);
    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        throw new TypeError(`Invalid day key: ${dayKey}`);
    }
    return Math.floor(timestamp / MILLISECONDS_PER_DAY);
}

export function isDayKey(value) {
    try {
        dayKeyToOrdinal(value);
        return true;
    } catch {
        return false;
    }
}

export function differenceInCalendarDays(laterDayKey, earlierDayKey) {
    return dayKeyToOrdinal(laterDayKey) - dayKeyToOrdinal(earlierDayKey);
}

export function getWeekForProgressDay(progressDay) {
    const day = Math.max(1, Math.trunc(Number(progressDay) || 1));
    return Math.ceil(day / 7);
}

export function getDailyReward(progressDay) {
    const day = Math.max(1, Math.trunc(Number(progressDay) || 1));
    const baseAmount = DAILY_BASE_REWARDS[(day - 1) % DAILY_BASE_REWARDS.length];
    const week = getWeekForProgressDay(day);
    const multiplier = Math.min(week, MAX_WEEKLY_MULTIPLIER);
    return Object.freeze({
        progressDay: day,
        week,
        dayInWeek: (day - 1) % 7 + 1,
        baseAmount,
        multiplier,
        amount: baseAmount * multiplier,
    });
}
export function getPreviousWeekCheckpoint(progressDay) {
    const day = Math.max(1, Math.trunc(Number(progressDay) || 1));
    return Math.max(1, (Math.ceil(day / 7) - 1) * 7);
}

export function resolveNextDailyProgress(dailyState, todayDayKey) {
    if (!isDayKey(todayDayKey)) throw new TypeError('A valid Delhi day key is required.');
    const previousDay = Math.max(0, Math.trunc(Number(dailyState?.progressDay) || 0));
    const lastClaimDayKey = isDayKey(dailyState?.lastClaimDayKey)
        ? dailyState.lastClaimDayKey
        : null;

    if (!lastClaimDayKey || previousDay === 0) {
        return Object.freeze({ status: 'claimable', progressDay: 1, missedDays: 0 });
    }

    const difference = differenceInCalendarDays(todayDayKey, lastClaimDayKey);
    if (difference < 0) {
        return Object.freeze({
            status: 'clock-regression',
            progressDay: previousDay,
            missedDays: 0,
        });
    }
    if (difference === 0) {
        return Object.freeze({
            status: 'already-claimed',
            progressDay: previousDay,
            missedDays: 0,
        });
    }
    if (difference === 1) {
        return Object.freeze({
            status: 'claimable',
            progressDay: previousDay + 1,
            missedDays: 0,
        });
    }
    return Object.freeze({
        status: 'claimable',
        progressDay: getPreviousWeekCheckpoint(previousDay),
        missedDays: difference - 1,
    });
}
