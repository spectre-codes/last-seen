/** The strip map stores distance a little past the edge of sight, so that edge can be drawn cleanly. */
export const REACH = 1.3;
/** The stored value exactly at the edge of sight. */
export const SIGHT_EDGE = 1 - 1 / REACH;
