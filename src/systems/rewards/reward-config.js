export const REWARD_SCHEMA_VERSION = 1;
export const REWARD_STORAGE_KEY = 'dairyRewards:v1';
export const REWARD_TIME_ZONE = 'Asia/Kolkata';

export const REWARD_TYPES = Object.freeze({
    DAILY_SIGN_IN: 'daily-sign-in',
    HIDDEN: 'hidden',
    GHEE_HIDDEN: 'ghee-hidden',
    FARM: 'farm',
    MCC: 'mcc',
    GHEE_MCC: 'ghee-mcc',
    MPP: 'mpp',
    GPP: 'gpp',
    GPP_VIDEO: 'gpp-video',
    DC: 'dc',
    DELIVERY: 'delivery',
});

// Base face values shown on the daily spin wheel (week 1). Later weeks scale
// these up to MAX_WEEKLY_MULTIPLIER before the wheel is drawn, so the wheel
// segment labels always match the amount actually claimed that week.
export const WHEEL_BASE_VALUES = Object.freeze([10, 20, 30, 50, 70, 100]);
export const MAX_WEEKLY_MULTIPLIER = 3;

// Identifies the rare direct-product wheel segment. Winning it grants no
// coins — the win itself is the reward, recorded in the ledger for history.
export const WHEEL_PRODUCT_ID = 'buffalo-milk';
export const WHEEL_PRODUCT_LABEL = 'Buffalo Milk';
export const WHEEL_PRODUCT_PROBABILITY = 0.01;

export const REWARD_AMOUNTS = Object.freeze({
    [REWARD_TYPES.HIDDEN]: 20,
    [REWARD_TYPES.GHEE_HIDDEN]: 20,
    [REWARD_TYPES.FARM]: 75,
    [REWARD_TYPES.MCC]: 100,
    [REWARD_TYPES.GHEE_MCC]: 100,
    [REWARD_TYPES.MPP]: 150,
    [REWARD_TYPES.GPP]: 150,
    [REWARD_TYPES.GPP_VIDEO]: 50,
    [REWARD_TYPES.DC]: 125,
    [REWARD_TYPES.DELIVERY]: 150,
});

export const PROCESS_REWARD_TYPES = Object.freeze([
    REWARD_TYPES.FARM,
    REWARD_TYPES.MCC,
    REWARD_TYPES.GHEE_MCC,
    REWARD_TYPES.MPP,
    REWARD_TYPES.GPP,
    REWARD_TYPES.GPP_VIDEO,
    REWARD_TYPES.DC,
    REWARD_TYPES.DELIVERY,
]);

export const HIDDEN_REWARD_TYPES = Object.freeze([
    REWARD_TYPES.HIDDEN,
    REWARD_TYPES.GHEE_HIDDEN,
]);

export const MAX_HIDDEN_REWARDS_PER_DAY = 2;
