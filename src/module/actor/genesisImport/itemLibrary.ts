import { foundryApi } from "module/api/foundryApi";
import SplittermondItem from "module/item/item";
import SplittermondSpellItem from "module/item/spell";
import { StrengthDataModel } from "module/item/dataModel/StrengthDataModel";
import { MasteryDataModel } from "module/item/dataModel/MasteryDataModel";
import { splittermond } from "module/config";
import { parseAvailableIn } from "../sheets/parseAvailableIn";
import type { ImportedSpell } from "./spellImport";
import type { TraitRequest, ImportedTrait } from "./characterImport";

type Request = ImportedSpell | TraitRequest;
export type ItemLibrary = Map<Request, SplittermondItem[]>;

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

function nameKey(type: string, name: string) {
    return type + "|" + name.trim().replace(/\s+/g, " ").toLowerCase();
}

// Only costs and thresholds are metadata. A specialization such as "(Eis)" belongs to the name.
function candidateName(type: string, name: string) {
    const full = nameKey(type, name);
    const suffix =
        type === "strength" ? / \(\d\*?\)$/.exec(full) : type === "mastery" ? / \(schwelle (\d)\)$/.exec(full) : null;
    const base = suffix ? full.slice(0, suffix.index) : full;
    const threshold = suffix?.[1] === undefined ? undefined : Number(suffix[1]);
    return { full, base, threshold };
}

function masteryPriority(system: MasteryDataModel, skill: string, level: number) {
    const sameLevel = !system.level || system.level === level;
    if (system.skill === skill) return sameLevel ? 3 : 0;
    if (!system.availableIn?.trim()) return !system.skill && sameLevel ? 1 : 0;
    const options = parseAvailableIn(system.availableIn, [...splittermond.skillGroups.all]);
    const listed = options.some(
        (option) => option.skill === skill && (option.level === null ? sameLevel : option.level === level)
    );
    return listed ? 2 : 0;
}

export function traitSystem(item?: SplittermondItem) {
    const system = item?.system;
    return system instanceof MasteryDataModel || system instanceof StrengthDataModel ? system : undefined;
}

function templatePriority(item: SplittermondItem, request: Request) {
    if (request.type === "spell") {
        if (!(item instanceof SplittermondSpellItem) || item.incomplete) return 0;
        const templateId = item.genesisSpell?.id;
        const id = request.flags.splittermond.genesisSpell.id;
        return !templateId || !id || templateId === id ? 1 : 0;
    }
    const system = traitSystem(item);
    if (!system) return 0;
    const useful =
        hasDescription(system.description, ...request.keys) || system.source || system.modifier || item.effects.size;
    if (system instanceof StrengthDataModel) {
        return useful || system.multiSelectable || system.onCreationOnly || system.origin || system.level !== 1 ? 1 : 0;
    }
    if (request.type !== "mastery" || !(useful || system.isGrandmaster || system.isManeuver || system.availableIn))
        return 0;
    return masteryPriority(system, request.system.skill, request.system.level);
}

// An owned mastery belongs to its chosen skill, even if its template lists other skills.
export function existingTrait(items: readonly SplittermondItem[], trait: ImportedTrait) {
    const matches = bestMatches(items, trait, (item) => {
        if (trait.type === "strength") return 1;
        return item.system instanceof MasteryDataModel && item.system.skill === trait.system.skill ? 1 : 0;
    });
    return matches.length > 1 ? null : matches[0];
}

// Skill specificity comes first, then exact spelling. A tie at the best rank stays ambiguous.
function bestMatches(
    items: readonly SplittermondItem[],
    request: ImportedTrait | ImportedSpell,
    priority: (item: SplittermondItem) => number
) {
    const key = nameKey(request.type, request.name);
    const best: SplittermondItem[] = [];
    let highest = 0;
    for (const item of items) {
        if (item.type !== request.type) continue;
        const { full, base, threshold } = candidateName(item.type, item.name);
        if (full !== key && base !== key) continue;
        if (request.type === "mastery" && threshold !== undefined && threshold !== request.system.level) continue;
        const tier = priority(item);
        if (!tier) continue;
        const rank = tier * 2 + Number(full === key);
        if (rank < highest) continue;
        if (rank > highest) best.length = 0;
        best.push(item);
        highest = rank;
    }
    return best;
}

export async function itemLibrary(requests: Request[]) {
    const library: ItemLibrary = new Map();
    const candidates = new Map<string, SplittermondItem[]>();
    for (const request of requests) {
        if (request.name.trim()) candidates.set(nameKey(request.type, request.name), []);
    }

    function lookup(type: string, name: string) {
        const { full, base } = candidateName(type, name);
        return candidates.get(full) ?? candidates.get(base);
    }

    function collect(item: FoundryDocument | null) {
        if (!(item instanceof SplittermondItem)) return;
        const matches = lookup(item.type, item.name);
        if (matches && item.visible && item.testUserPermission(foundryApi.currentUser, "OBSERVER")) matches.push(item);
    }

    function resolve() {
        const missing = new Set<string>();
        for (const request of requests) {
            if (library.has(request)) continue;
            const key = nameKey(request.type, request.name);
            const items = candidates.get(key);
            if (!items) continue;
            const matches = bestMatches(items, request, (item) => templatePriority(item, request));
            if (matches.length) library.set(request, matches);
            else missing.add(key);
        }
        candidates.clear();
        for (const key of missing) candidates.set(key, []);
    }

    if (candidates.size) {
        foundryApi.collections.items.forEach(collect);
        resolve();
    }
    if (candidates.size) {
        const packs = foundryApi.collections.packs.filter((pack) => pack.documentName === "Item" && pack.visible);
        await Promise.all(packs.map(loadPack));
        resolve();
    }

    async function loadPack(pack: foundry.documents.collections.CompendiumCollection) {
        try {
            const index = await pack.getIndex();
            for (const { type, name, uuid } of index) {
                if (typeof type !== "string" || typeof name !== "string" || typeof uuid !== "string") continue;
                if (lookup(type, name)) collect(await foundryApi.utils.fromUUID(uuid));
            }
        } catch (error) {
            console.warn("Splittermond | Failed to look up items in", pack.title, error);
        }
    }

    return library;
}
