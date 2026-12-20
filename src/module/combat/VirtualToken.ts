export interface VirtualToken {
    name: string;
    startTick: number;
    interval: number;
    times: number;
    description: string;
    /** Path to the image file */
    img: string;
    level: number;
    statusId: string;
    macroRef?: { name: string | null; uuid: string | null };
    postDescription?: boolean;
    /** World-time events are projected onto the bar for display only. */
    worldTime?: boolean;
    expiryOnly?: boolean;
    completed?: number;
}
