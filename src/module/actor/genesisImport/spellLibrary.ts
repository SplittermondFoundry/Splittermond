import { foundryApi } from "module/api/foundryApi";
import SplittermondSpellItem from "module/item/spell";
import type { ImportedSpell } from "./spellImport";

function spellName(name: string) {
    return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function spellLibrary(spells: ImportedSpell[]) {
    const wanted = new Map<string, ImportedSpell[]>();
    const library = new Map<ImportedSpell, SplittermondSpellItem | null>();
    for (const spell of spells) {
        const key = spellName(spell.name);
        if (key) wanted.set(key, [...(wanted.get(key) ?? []), spell]);
    }

    function collect(item: FoundryDocument | null) {
        if (!(item instanceof SplittermondSpellItem)) return;
        const requests = wanted.get(spellName(item.name));
        if (!requests) return;
        if (!item.visible || !item.testUserPermission(foundryApi.currentUser, "OBSERVER") || item.incomplete) return;
        const templateId = item.genesisSpell?.id;
        for (const spell of requests) {
            const id = spell.flags.splittermond.genesisSpell.id;
            if (templateId && id && templateId !== id) continue;
            // Only compatible templates compete. A second match makes the choice ambiguous.
            library.set(spell, library.has(spell) ? null : item);
        }
    }

    if (wanted.size) {
        foundryApi.collections.items.forEach(collect);
        for (const [key, requests] of wanted) {
            const missing = requests.filter((spell) => !library.has(spell));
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
                if (type !== "spell" || typeof name !== "string" || typeof uuid !== "string") continue;
                if (wanted.has(spellName(name))) collect(await foundryApi.utils.fromUUID(uuid));
            }
        } catch (error) {
            console.warn("Splittermond | Failed to look up spells in", pack.title, error);
        }
    }

    return library;
}
