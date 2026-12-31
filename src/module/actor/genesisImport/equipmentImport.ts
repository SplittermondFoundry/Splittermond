import { foundryApi } from "module/api/foundryApi";
import { splittermond } from "module/config";
import type { ItemFeature } from "module/config/itemFeatures";
import type { GenesisCharacter, GenesisFeature, GenesisWeapon } from "./types";

export function itemIcon(icons: Readonly<Record<string, string>>, name: string) {
    return Object.prototype.hasOwnProperty.call(icons, name) ? icons[name] : icons.default;
}

function features(entries?: GenesisFeature[]) {
    const internalFeatureList: { name: ItemFeature; value: number }[] = [];
    for (const feature of entries ?? []) {
        const label = feature.name.replace(/\s*\d+\s*$/, "").trim();
        const name = splittermond.itemFeatures.find((candidate) => candidate.toLowerCase() === label.toLowerCase());
        if (name) {
            internalFeatureList.push({ name, value: parseInt(String(feature.value ?? 1)) });
        } else {
            console.warn(`Splittermond | Unknown feature: ${label}`);
            foundryApi.warnUser("splittermond.message.featureParsingFailure", { feature: label });
        }
    }
    return { internalFeatureList };
}

function fightingSkill(label: string) {
    return splittermond.skillGroups.fighting.find(
        (skill) => foundryApi.localize(`splittermond.skillLabel.${skill}`).toLowerCase() === label.toLowerCase()
    );
}

function attack(weapon: GenesisWeapon) {
    return {
        skill: fightingSkill(weapon.skill),
        attribute1: weapon.attribute1Id.toLowerCase(),
        attribute2: weapon.attribute2Id.toLowerCase(),
        features: features(weapon.features),
        damage: { stringInput: weapon.damage ?? null },
        weaponSpeed: weapon.weaponSpeed,
    };
}

type Attack = ReturnType<typeof attack>;
type RangedAttack = Attack & { range: number };

function weapons(data: GenesisCharacter) {
    const weapons: {
        type: "weapon";
        name: string;
        img: string;
        system: Attack & { range?: number; secondaryAttack?: RangedAttack };
    }[] = [];
    for (const entry of data.meleeWeapons) {
        if (entry.name === "Waffenlos") continue;
        weapons.push({
            type: "weapon",
            name: entry.name,
            img: itemIcon(splittermond.icons.weapon, entry.name),
            system: attack(entry),
        });
    }
    for (const entry of data.longRangeWeapons) {
        const existing = weapons.find((item) => item.name === entry.name);
        const ranged = { ...attack(entry), range: entry.range };
        if (existing) {
            existing.system.secondaryAttack = ranged;
        } else {
            weapons.push({
                type: "weapon",
                name: entry.name,
                img: itemIcon(splittermond.icons.weapon, entry.name),
                system: ranged,
            });
        }
    }
    return weapons;
}

export function genesisEquipmentImport(data: GenesisCharacter) {
    return [
        ...data.armors.map((armor) => ({
            type: "armor" as const,
            name: armor.name,
            img: itemIcon(splittermond.icons.armor, armor.name),
            system: {
                defenseBonus: armor.defense,
                tickMalus: armor.tickMalus,
                handicap: armor.handicap,
                damageReduction: armor.damageReduction,
                features: features(armor.features),
            },
        })),
        ...data.shields.map((shield) => ({
            type: "shield" as const,
            name: shield.name,
            img: itemIcon(splittermond.icons.shield, shield.name),
            system: {
                skill: fightingSkill(shield.skill),
                defenseBonus: shield.defensePlus,
                tickMalus: shield.tickMalus,
                handicap: shield.handicap,
                features: features(shield.features),
            },
        })),
        ...weapons(data),
        ...data.items.map((item) => ({
            type: "equipment" as const,
            name: item.name,
            img: itemIcon(splittermond.icons.equipment, item.name),
            system: { quantity: item.count },
        })),
    ];
}
