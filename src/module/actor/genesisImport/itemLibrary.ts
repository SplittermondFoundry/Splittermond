import { foundryApi } from "module/api/foundryApi";
import SplittermondItem from "module/item/item";
import SplittermondSpellItem from "module/item/spell";
import { MasteryDataModel } from "module/item/dataModel/MasteryDataModel";
import { splittermond } from "module/config";
import { parseAvailableIn } from "../sheets/parseAvailableIn";
import type { ImportedSpell } from "./spellImport";
import type { DescriptionRequest } from "./characterImport";

type Request = ImportedSpell | DescriptionRequest;
export type ItemLibrary = Map<Request, SplittermondItem | null>;

export function hasDescription(text: string | null | undefined, ...keys: string[]) {
    if (!text?.trim()) return false;
    // Replace only the complete Genesis notice. Keep any text added to it.
    const lines = text.trim().split(/\r?\n/);
    return !(
        lines.length === 3 &&
        lines[0] === "Du hast keine Lizenz beim Uhrwerk Verlag gekauft." &&
        keys.some((key) => lines[1] === `Key: ${key}`) &&
        /^siehe .+, S\.\s*\d+$/.test(lines[2])
    );
}

function templateKey(type: string, name: string) {
    return type + "|" + name.trim().replace(/\s+/g, " ").toLowerCase();
}

function compatible(item: SplittermondItem, request: Request) {
    if (request.type === "spell") {
        if (!(item instanceof SplittermondSpellItem) || item.incomplete) return false;
        const templateId = item.genesisSpell?.id;
        const id = request.flags.splittermond.genesisSpell.id;
        return !templateId || !id || templateId === id;
    }
    const system = item.system;
    if (!("description" in system) || !hasDescription(system.description, ...request.keys)) return false;
    if (request.type === "strength") return true;
    if (!(system instanceof MasteryDataModel)) return false;
    const { skill, level } = request.system;
    const sameLevel = !system.level || system.level === level;
    if (system.skill) return system.skill === skill && sameLevel;
    if (!system.availableIn?.trim()) return sameLevel;
    const options = parseAvailableIn(system.availableIn, [...splittermond.skillGroups.all]);
    return options.some(
        (option) => option.skill === skill && (option.level === null ? sameLevel : option.level === level)
    );
}

export async function itemLibrary(requests: Request[]) {
    const wanted = new Map<string, Request[]>();
    const library: ItemLibrary = new Map();
    for (const request of requests) {
        if (!request.name.trim()) continue;
        const key = templateKey(request.type, request.name);
        wanted.set(key, [...(wanted.get(key) ?? []), request]);
    }

    function collect(item: FoundryDocument | null) {
        if (!(item instanceof SplittermondItem)) return;
        const candidates = wanted.get(templateKey(item.type, item.name));
        if (!candidates || !item.visible || !item.testUserPermission(foundryApi.currentUser, "OBSERVER")) return;
        for (const request of candidates) {
            if (!compatible(item, request)) continue;
            // Only compatible templates compete. A second match makes the choice ambiguous.
            library.set(request, library.has(request) ? null : item);
        }
    }

    if (wanted.size) {
        foundryApi.collections.items.forEach(collect);
        for (const [key, requests] of wanted) {
            const missing = requests.filter((request) => !library.has(request));
            if (missing.length) wanted.set(key, missing);
            else wanted.delete(key);
        }
    }
    if (wanted.size) {
        const packs = foundryApi.collections.packs.filter((pack) => pack.documentName === "Item" && pack.visible);
        await Promise.all(packs.map(loadPack));
    }

    async function loadPack(pack: foundry.documents.collections.CompendiumCollection) {
        try {
            const index = await pack.getIndex();
            for (const { type, name, uuid } of index) {
                if (typeof type !== "string" || typeof name !== "string" || typeof uuid !== "string") continue;
                if (wanted.has(templateKey(type, name))) collect(await foundryApi.utils.fromUUID(uuid));
            }
        } catch (error) {
            console.warn("Splittermond | Failed to look up items in", pack.title, error);
        }
    }

    return library;
}
