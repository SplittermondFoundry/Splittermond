import type { CharacterBiography } from "module/actor/dataModel/CharacterDataModel";

export interface BiographyTemplateData {
    characterNotes?: { value: string; content: string };
    characterDetails?: {
        name: `system.appearance.${keyof CharacterBiography["appearance"]}` | "system.birthplace";
        label: `splittermond.biographyDetails.${keyof CharacterBiography["appearance"] | "birthplace"}`;
        value: string;
    }[];
}
