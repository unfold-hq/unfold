/** What the made-up agency asks for an hour, in euros. */
export const HOURLY_RATE = 95;

/** How long the made-up task takes: as it was, and twice when it is done sooner. */
export const HOURS = [12, 8, 4] as const;

export const HOURS_BEFORE = HOURS[0];

/** What the task costs the client when the agency asks a price for the task and not for the time. */
export const TASK_PRICE = HOURS_BEFORE * HOURLY_RATE;

export const billedByHour = (hours: number): number => hours * HOURLY_RATE;

export const billedLess = (hours: number): number => TASK_PRICE - billedByHour(hours);
