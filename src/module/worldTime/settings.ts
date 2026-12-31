import { foundryApi } from "module/api/foundryApi";
import { settings } from "module/settings";

function worldTimeSetting<Key extends string>(key: Key, defaultValue: boolean) {
    let accessor: Awaited<ReturnType<typeof settings.registerBoolean>>;
    return {
        key,
        async register(onChange: () => void) {
            accessor = await settings.registerBoolean(key, {
                scope: "world",
                config: false,
                default: defaultValue,
                onChange,
            });
        },
        get: () => accessor.get(),
        async set(value: boolean) {
            if (!foundryApi.currentUser.isGM) throw new Error("Only a GM may configure world time");
            await accessor.set(value);
        },
    };
}

export const hideWorldTime = worldTimeSetting("hideWorldTime", false);
export const pauseWorldTime = worldTimeSetting("pauseWorldTime", false);
export const worldTimeFromTicks = worldTimeSetting("worldTimeFromTicks", true);
export const worldTimeSettings = [hideWorldTime, pauseWorldTime, worldTimeFromTicks] as const;
export type WorldTimeSettingKey = (typeof worldTimeSettings)[number]["key"];

let registered = false;

export async function registerWorldTimeSettings(onChange: () => void): Promise<boolean> {
    registered = false;
    try {
        await Promise.all(worldTimeSettings.map((setting) => setting.register(onChange)));
        registered = true;
    } catch (error) {
        console.error("Splittermond | World time setting registration failed", error);
    }
    return registered;
}

export function recordsCombatTime(): boolean {
    // The synchronous combat hook cannot wait for the settings queue during startup.
    return registered && !pauseWorldTime.get() && worldTimeFromTicks.get();
}
