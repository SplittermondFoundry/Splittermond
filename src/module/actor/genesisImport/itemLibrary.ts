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
// Each group contains the best matches from one source, world before packs.
export type ItemLibrary = Map<Request, SplittermondItem[][]>;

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

function masteryBase(name: string) {
    return /^(.+) \([^()]+\)$/.exec(name)?.[1];
}

export function generalMasteryName(name: string, template: SplittermondItem) {
    const base = masteryBase(name);
    return base && nameKey("mastery", base) === candidateName(template.type, template.name).base ? base : undefined;
}

function strengthPlaceholder(base: string, key: string) {
    const parts = base.split(/\.\.\.|…/);
    if (parts.length !== 2) return false;
    const [prefix, suffix] = parts;
    return (
        prefix !== "strength|" &&
        key.startsWith(prefix) &&
        key.endsWith(suffix) &&
        key.length > prefix.length + suffix.length
    );
}

function masteryPriority(system: MasteryDataModel, skill: string, level: number, requireLevel: boolean) {
    const sameLevel = (!requireLevel && !system.level) || system.level === level;
    const direct = system.skill === skill;
    // A general mastery may specify its threshold only in the availability list.
    if (direct && sameLevel) return 3;
    if (direct && system.level) return 0;
    if (!system.availableIn?.trim()) return !system.skill && sameLevel ? 1 : 0;
    const options = parseAvailableIn(system.availableIn, [...splittermond.skillGroups.all]);
    const listed = options.some(
        (option) => option.skill === skill && (option.level === null ? sameLevel : option.level === level)
    );
    if (!listed) return 0;
    return direct ? 3 : 2;
}

export function traitSystem(item?: SplittermondItem) {
    const system = item?.system;
    return system instanceof MasteryDataModel || system instanceof StrengthDataModel ? system : undefined;
}

function templatePriority(item: SplittermondItem, request: Request, requireLevel = false) {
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
    return masteryPriority(system, request.system.skill, request.system.level, requireLevel);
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
    priority: (item: SplittermondItem, requireLevel: boolean) => number,
    general = false
) {
    const key = nameKey(request.type, request.name);
    const best: SplittermondItem[] = [];
    let highest = 0;
    for (const item of items) {
        if (item.type !== request.type) continue;
        const { full, base, threshold } = candidateName(item.type, item.name);
        if (!general && full !== key && base !== key) continue;
        if (general && request.type === "strength" && !strengthPlaceholder(base, key)) continue;
        if (request.type === "mastery" && threshold !== undefined && threshold !== request.system.level) continue;
        const tier = priority(item, general && threshold === undefined);
        if (!tier || (general && request.type === "mastery" && tier < 2)) continue;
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
    type Sources = { world: SplittermondItem[]; packs: SplittermondItem[] };
    const candidates = new Map<string, Sources>();
    const placeholders: Sources = { world: [], packs: [] };
    const strengths: string[] = [];
    for (const request of requests) {
        if (!request.name.trim()) continue;
        const key = nameKey(request.type, request.name);
        candidates.set(key, { world: [], packs: [] });
        if (request.type === "strength") strengths.push(key);
        const base = request.type === "mastery" && masteryBase(key);
        if (base) candidates.set(base, { world: [], packs: [] });
    }

    function lookup(type: string, name: string) {
        const { full, base } = candidateName(type, name);
        const exact = candidates.get(full) ?? candidates.get(base);
        if (exact || type !== "strength" || !/\.\.\.|…/.test(base)) return exact;
        return strengths.some((key) => strengthPlaceholder(base, key)) ? placeholders : undefined;
    }

    function collect(item: FoundryDocument | null, source: keyof Sources) {
        if (!(item instanceof SplittermondItem)) return;
        const matches = lookup(item.type, item.name);
        if (matches && item.visible && item.testUserPermission(foundryApi.currentUser, "OBSERVER"))
            matches[source].push(item);
    }
    if (!candidates.size) return library;
    foundryApi.collections.items.forEach((item) => collect(item, "world"));
    const packs = foundryApi.collections.packs.filter((pack) => pack.documentName === "Item" && pack.visible);
    await Promise.all(packs.map(loadPack));

    for (const request of requests) {
        const key = nameKey(request.type, request.name);
        function groups(sources: Sources | undefined, general = false) {
            if (!sources) return [];
            const priority = (item: SplittermondItem, requireLevel: boolean) =>
                templatePriority(item, request, requireLevel);
            return [sources.world, sources.packs]
                .map((items) => bestMatches(items, request, priority, general))
                .filter((group) => group.length);
        }
        // A specific compendium entry takes precedence over a general world template.
        let matches = groups(candidates.get(key));
        if (!matches.length && request.type === "strength") matches = groups(placeholders, true);
        if (!matches.length && request.type === "mastery") {
            const base = masteryBase(key);
            if (base) matches = groups(candidates.get(base), true);
        }
        if (matches.length) library.set(request, matches);
    }

    async function loadPack(pack: foundry.documents.collections.CompendiumCollection) {
        try {
            const index = await pack.getIndex();
            for (const { type, name, uuid } of index) {
                if (typeof type !== "string" || typeof name !== "string" || typeof uuid !== "string") continue;
                if (lookup(type, name)) collect(await foundryApi.utils.fromUUID(uuid), "packs");
            }
        } catch (error) {
            console.warn("Splittermond | Failed to look up items in", pack.title, error);
        }
    }

    return library;
}
