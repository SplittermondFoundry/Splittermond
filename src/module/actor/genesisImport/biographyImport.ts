import type { CharacterBiography } from "module/actor/dataModel/CharacterDataModel";
import type { DeepPartial } from "module/api/DataModel";

export function genesisBiographyImport(data: Record<string, unknown>): DeepPartial<CharacterBiography> {
    const appearance: Partial<CharacterBiography["appearance"]> = {};
    for (const [source, target] of [
        ["hairColor", "hairColor"],
        ["eyeColor", "eyeColor"],
        // Genesis uses furColor for both skin and fur in its character editor.
        ["furColor", "skinColor"],
    ] as const) {
        const value = data[source];
        if (typeof value === "string" && value.trim()) appearance[target] = value.trim();
    }
    for (const [source, target, unit] of [
        ["size", "height", "cm"],
        ["weight", "weight", "kg"],
    ] as const) {
        const value = data[source];
        // Unfilled Genesis measurements are zero; omit them to preserve manual entries on updates.
        if (typeof value === "number" && Number.isFinite(value) && value > 0) {
            appearance[target] = `${value} ${unit}`;
        }
    }
    const biography: DeepPartial<CharacterBiography> = {};
    if (Object.keys(appearance).length) biography.appearance = appearance;
    if (typeof data.birthplace === "string" && data.birthplace.trim()) biography.birthplace = data.birthplace.trim();
    if (typeof data.notes === "string" && data.notes.trim()) {
        // Genesis exports plain text, while the sheet stores rich text.
        const text = data.notes.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        biography.notes = `<p>${text.replace(/\r\n?|\n/g, "<br>")}</p>`;
    }
    return biography;
}
