export const REWARD_SCHEMA_VERSION = 1;
export const REWARD_STORAGE_KEY = 'dairyRewards:v1';
export const REWARD_TIME_ZONE = 'Asia/Kolkata';

export const REWARD_TYPES = Object.freeze({
    DAILY_SIGN_IN: 'daily-sign-in',
    HIDDEN: 'hidden',
    FARM: 'farm',
    MCC: 'mcc',
    MPP: 'mpp',
    DC: 'dc',
    DELIVERY: 'delivery',
});

export const DAILY_BASE_REWARDS = Object.freeze([10, 15, 20, 25, 30, 40, 50]);
export const MAX_WEEKLY_MULTIPLIER = 5;

export const REWARD_AMOUNTS = Object.freeze({
    [REWARD_TYPES.HIDDEN]: 20,
    [REWARD_TYPES.FARM]: 75,
    [REWARD_TYPES.MCC]: 100,
    [REWARD_TYPES.MPP]: 150,
    [REWARD_TYPES.DC]: 125,
    [REWARD_TYPES.DELIVERY]: 150,
});

export const PROCESS_REWARD_TYPES = Object.freeze([
    REWARD_TYPES.FARM,
    REWARD_TYPES.MCC,
    REWARD_TYPES.MPP,
    REWARD_TYPES.DC,
    REWARD_TYPES.DELIVERY,
]);

export const MAX_HIDDEN_REWARDS_PER_DAY = 2;
