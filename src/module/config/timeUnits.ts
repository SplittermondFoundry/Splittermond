export type TimeUnit = (typeof timeUnits)[number];
const timeUnits = ["T", "min"] as const;
const relativeDurations: Record<TimeUnit, number> = {
    T: 1,
    min: 120,
};

export const time = {
    timeUnits,
    relativeDurations,
    // World time controls use seconds, whereas relativeDurations counts combat ticks.
    timeSteps: [60, 300, 900, 1800, 3600, 10800, 21600, 28800, 43200, 86400, 259200, 604800, 2592000] as const,
    quickTimeSteps: [60, 300, 1800, 21600] as const,
};
