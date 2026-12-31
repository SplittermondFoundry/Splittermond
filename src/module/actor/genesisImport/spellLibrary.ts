import { foundryApi } from "module/api/foundryApi";
import SplittermondSpellItem from "module/item/spell";

function spellName(name: string) {
    return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function spellLibrary(names: string[]) {
    const wanted = new Set(names.map(spellName).filter(Boolean));
    const library = new Map<string, SplittermondSpellItem | null>();

    function collect(item: FoundryDocument | null) {
        if (!(item instanceof SplittermondSpellItem)) return;
        const key = spellName(item.name);
        if (!wanted.has(key)) return;
        if (!item.visible || !item.testUserPermission(foundryApi.currentUser, "OBSERVER") || item.incomplete) return;
        // An ambiguous name must not depend on collection or pack order.
        library.set(key, library.has(key) ? null : item);
    }

    if (wanted.size) {
        foundryApi.collections.items.forEach(collect);
        for (const key of library.keys()) wanted.delete(key);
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

    return (name: string, id: string) => {
        const item = library.get(spellName(name));
        if (item?.genesisSpell?.id && id && item.genesisSpell.id !== id) return;
        return item?.system;
    };
}
