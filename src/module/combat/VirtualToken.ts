export interface VirtualToken {
    name: string;
    startTick: number;
    interval: number;
    times: number;
    description: string;
    /** Path to the image file */
    img: string;
    /** Only condition cards can offer to remove a status item. */
    level?: number;
    statusId?: string;
    macroRef?: { name: string | null; uuid: string | null };
    postDescription?: boolean;
    expiryOnly?: boolean;
    hasSeparateExpiry?: boolean;
    customStart?: boolean;
    completed?: number;
}

export function statusTitle(token: VirtualToken) {
    if (!token.statusId || token.name.endsWith(` ${token.level}`)) return token.name;
    return `${token.name} ${token.level}`;
}
