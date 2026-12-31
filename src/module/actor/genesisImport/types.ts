import type { GenesisSpell } from "./spellImport";

export interface GenesisMastery {
    id: string;
    name: string;
    level: number;
    longDescription: string;
    specialization: boolean;
}

export interface GenesisFeature {
    name: string;
    value?: string | number;
}

export interface GenesisWeapon {
    name: string;
    skill: string;
    attribute1Id: string;
    attribute2Id: string;
    features?: GenesisFeature[];
    damage: string | null;
    weaponSpeed: number;
}

interface GenesisProtection {
    name: string;
    tickMalus: number;
    handicap: number;
    features?: GenesisFeature[];
}

export type GenesisCharacter = {
    name: string;
    race: string;
    gender: string | null;
    culture: string;
    background: string;
    education: string;
    freeExp: number;
    investedExp: number;
    telare?: number;
    hairColor?: string | null;
    eyeColor?: string | null;
    furColor?: string | null;
    size?: number | null;
    weight?: number | null;
    birthplace?: string | null;
    notes?: string | null;
    moonSign: { name: string; description: string };
    weaknesses: string[];
    languages: string[];
    cultureLores: string[];
    attributes: { id: string; value: number; startValue: number }[];
    skills: { id: string; points: number; masterships: GenesisMastery[] }[];
    powers: { id: string; name: string; count: number; longDescription: string }[];
    resources: { name: string; value: number; description: string | null }[];
    spells: GenesisSpell[];
    armors: (GenesisProtection & { defense: number; damageReduction: number })[];
    shields: (GenesisProtection & { skill: string; defensePlus: number })[];
    meleeWeapons: GenesisWeapon[];
    longRangeWeapons: (GenesisWeapon & { range: number })[];
    items: { name: string; count: number }[];
};
