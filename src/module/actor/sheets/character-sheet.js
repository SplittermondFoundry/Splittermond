import SplittermondSpeciesWizard from "../../apps/wizards/species.ts";
import SplittermondActorSheet from "./actor-sheet.js";
import { foundryApi } from "../../api/foundryApi";
import { TEMPLATE_BASE_PATH } from "module/data/SplittermondApplication";
import { splittermond } from "module/config/index.js";
import { isMember } from "module/util/util.js";

export default class SplittermondCharacterSheet extends SplittermondActorSheet {
    static DEFAULT_OPTIONS = {
        classes: ["splittermond", "sheet", "actor"],
        tag: "form",
        form: {
            submitOnChange: true,
        },
    };

    static TABS = {
        primary: {
            tabs: [
                { id: "editor", group: "primary", label: "splittermond.biography" },
                { id: "general", group: "primary", label: "splittermond.general" },
                { id: "skills", group: "primary", label: "splittermond.skills" },
                { id: "spells", group: "primary", label: "splittermond.spells" },
                { id: "fight", group: "primary", label: "splittermond.fight" },
                { id: "inventory", group: "primary", label: "splittermond.inventory" },
                { id: "status", group: "primary", label: "splittermond.status" },
            ],
            initial: "general",
        },
    };

    static PARTS = {
        header: {
            template: `${TEMPLATE_BASE_PATH}/sheets/actor/character-header.hbs`,
            templates: [
                `${TEMPLATE_BASE_PATH}/sheets/actor/parts/stats-section.hbs`,
                `${TEMPLATE_BASE_PATH}/sheets/actor/parts/focus-health.hbs`,
                `${TEMPLATE_BASE_PATH}/sheets/actor/parts/derived-attributes.hbs`,
            ],
        },
        tabs: super.NAVIGATION,
        editor: super.BIOGRAPHY_TAB,
        general: {
            template: `${TEMPLATE_BASE_PATH}/sheets/actor/character-general-tab.hbs`,
            scrollable: [""],
            classes: ["scrollable"],
        },
        skills: {
            template: `${TEMPLATE_BASE_PATH}/sheets/actor/character-skills-tab.hbs`,
            templates: [
                `${TEMPLATE_BASE_PATH}/sheets/actor/parts/attribute-input.hbs`,
                `${TEMPLATE_BASE_PATH}/sheets/actor/parts/mastery-list.hbs`,
                `${TEMPLATE_BASE_PATH}/sheets/actor/parts/mastery-by-skill.hbs`,
            ],
            scrollable: [".list.skills", ".list.masteries"],
            classes: ["scrollable"],
        },
        spells: super.SPELLS_TAB,
        fight: super.FIGHT_TAB,
        inventory: super.INVENTORY_TAB,
        status: super.STATUS_TAB,
    };

    /**
     * @returns {Promise<import("./biographyTemplateInterface").BiographyTemplateData & import("./combatActionsTemplateInterface").CombatActionsTemplateData & ApplicationRenderContext & Record<string, unknown>>}
     */
    async _prepareContext() {
        const sheetData = await super._prepareContext();

        sheetData.characterDetails = [
            ...Object.entries(sheetData.system.appearance).map(([field, value]) => ({
                name: `system.appearance.${field}`,
                label: `splittermond.biographyDetails.${field}`,
                value,
            })),
            {
                name: "system.birthplace",
                label: "splittermond.biographyDetails.birthplace",
                value: sheetData.system.birthplace,
            },
        ];

        if (!this.actor.isOwner) {
            delete sheetData.system.notes;
        } else if (sheetData.editable || sheetData.system.notes) {
            const value = sheetData.system.notes;
            sheetData.characterNotes = {
                value,
                // Keep editor formatting without interpreting free-form notes as Foundry commands.
                content: await foundryApi.utils.enrichHtml(value, {
                    relativeTo: this.actor,
                    secrets: true,
                    rolls: false,
                    documents: false,
                    links: false,
                    embeds: false,
                    custom: false,
                }),
            };
        }

        sheetData.hasRestActions = true;
        sheetData.system.experience.heroLevelName = foundryApi.localize(
            `splittermond.heroLevels.${sheetData.system.experience.heroLevel}`
        );

        sheetData.items.filter((item) => item.type === "strength").forEach((i) => (i.multiple = i.system.quantity > 1));

        sheetData.combatTabs = {
            tabs: [
                { id: "attack", group: "fight-action-type", label: "splittermond.attack" },
                { id: "defense", group: "fight-action-type", label: "splittermond.activeDefense" },
            ],
            initial: "attack",
        };

        return sheetData;
    }

    _hasValidItemType(itemType) {
        return isMember(splittermond.itemTypes.character.droppable, itemType);
    }
    async _onDropDocument(_e, itemData) {
        if (itemData.type === "species") {
            let wizard = new SplittermondSpeciesWizard(this.actor, itemData);
            return wizard.render(true);
        }

        if (itemData.type === "moonsign") {
            const moonsignIds = this.actor.items.filter((i) => i.type === "moonsign")?.map((i) => i.id);
            if (moonsignIds.length > 0) {
                const deleted = await this.actor.deleteEmbeddedDocuments("Item", moonsignIds);
            }
        }
        return super._onDropDocument(_e, itemData);
    }

    async _onRender(context, options) {
        await super._onRender(context, options);

        this.element.querySelectorAll('.attribute input[name$="value"]').forEach((el) => {
            el.addEventListener("change", this._onChangeAttribute.bind(this));
        });

        this.element.querySelectorAll('.attribute input[name$="start"]').forEach((el) => {
            el.addEventListener("change", (event) => {
                event.preventDefault();
                /** @type HTMLInputElement */
                const input = event.currentTarget;
                const value = parseInt(input.value);
                const attrBaseName = input.name.split(".")[2];
                const speciesValue = parseInt(
                    foundryApi.utils.resolveProperty(this.actor.toObject(), `system.attributes.${attrBaseName}.species`)
                );
                this.actor.update({
                    [`system.attributes.${attrBaseName}.initial`]: value - speciesValue,
                });
            });
        });
    }

    _onChangeAttribute(event) {
        event.preventDefault();

        const input = event.currentTarget;
        const value = parseInt(input.value);
        const attrBaseName = input.name.split(".")[2];
        const initialValue = parseInt(
            foundryApi.utils.resolveProperty(this.actor.toObject(), `system.attributes.${attrBaseName}.initial`)
        );
        const speciesValue = parseInt(
            foundryApi.utils.resolveProperty(this.actor.toObject(), `system.attributes.${attrBaseName}.species`)
        );
        return this.actor.update({
            [`system.attributes.${attrBaseName}.advances`]: value - initialValue - speciesValue,
        });
    }
}
