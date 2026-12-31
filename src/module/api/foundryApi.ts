import {
    type ChatMessageStyles,
    type CompendiumPacks,
    type FoundryCombat,
    type FoundryCombatant,
    type FoundryScene,
    type Hooks,
    type KeybindingActionBinding,
    type KeybindingActionConfig,
    type MergeObjectOptions,
    type SettingsConfig,
    type SettingTypeMapper,
    type Socket,
    type Speaker,
    type User,
    type WorldTime,
} from "./foundryTypes";
import type { FoundryRoll, NumericTerm, OperatorTerm } from "./Roll";
import { ChatMessage as ChatMessageApi, type FoundryChatMessage } from "./ChatMessage";
import { FoundryApplication } from "./Application";

declare const game: { time: Pick<WorldTime, "set"> };
declare const ui: {
    players: Pick<InstanceType<typeof FoundryApplication>, "element">;
    combat: Pick<InstanceType<typeof FoundryApplication>, "rendered" | "render"> & { viewed: FoundryCombat | null };
};

interface SheetRegistrationOptions {
    types?: string[];
    label?: string;
    makeDefault?: boolean;
}

function notificationsAreLoaded() {
    //@ts-ignore
    return !!ui && !!ui.notifications;
}

export const foundryApi = new (class FoundryApi {
    get time(): WorldTime {
        const nativeTime = game.time;
        return {
            get worldTime() {
                // Foundry's server sync truncates the runtime clock, but core.time retains half seconds.
                return foundryApi.settings.get<number>("core", "time");
            },
            advance(seconds) {
                return nativeTime.set(this.worldTime + seconds);
            },
            set(seconds) {
                return nativeTime.set(seconds);
            },
        };
    }

    configureCombatTime(secondsPerTick: number): void {
        CONFIG.time.roundTime = secondsPerTick;
        CONFIG.time.turnTime = 0;
    }

    placeWorldTimeHud(element: HTMLElement): void {
        const players = ui.players;
        const activePlayers = players.element.querySelector("#players-active");
        (activePlayers ?? players.element).prepend(element);
    }
    /**
     * @param messageKey the key to an entry in the localization file
     * @param templateArgs the arguments to be inserted into the localized string
     */
    reportError(messageKey: string, templateArgs?: Record<string, string>): void {
        const message = templateArgs ? this.format(messageKey, templateArgs) : this.localize(messageKey);
        //@ts-ignore
        void (notificationsAreLoaded() ? ui.notifications.error(message) : console.error(message));
    }

    /**
     * @param messageKey the key to an entry in the localization file
     * @param templateArgs the arguments to be inserted into the localized string
     */
    warnUser(messageKey: string, templateArgs?: Record<string, string>): void {
        const message = templateArgs ? this.format(messageKey, templateArgs) : this.localize(messageKey);
        //@ts-ignore
        void (notificationsAreLoaded() ? ui.notifications.warn(message) : console.warn(message));
    }

    /**
     * @param messageKey the key to an entry in the localization file
     * @param templateArgs the arguments to be inserted into the localized string
     */
    informUser(messageKey: string, templateArgs?: Record<string, string>): void {
        const message = templateArgs ? this.format(messageKey, templateArgs) : this.localize(messageKey);
        // @ts-ignore
        void (notificationsAreLoaded() ? ui.notifications.info(message) : console.log(message));
    }

    get messages(): { get: (id: string) => FoundryChatMessage } & Pick<Collection<FoundryChatMessage>, "some"> {
        //@ts-ignore
        return game.messages;
    }

    get renderer(): (template: string, data: object) => Promise<string> {
        //@ts-ignore
        return renderTemplate;
    }

    createChatMessage(chatData: object): Promise<FoundryChatMessage> {
        //@ts-ignore
        return ChatMessage.create(chatData);
    }

    createItem(data: object, options: object = {}): Promise<Item> {
        //@ts-ignore
        return Item.create(data, options);
    }

    createActor(data: object, options: object = {}): Promise<Actor> {
        //@ts-ignore
        return Actor.create(data, options);
    }

    /**
     * @param {actor:Actor,scene:Scene,token:TokenDocument, alias:string} data object containing the actor
     * @return  the token that is registered as the speaker
     */
    getSpeaker(data: object): Speaker {
        //@ts-ignore
        return ChatMessage.getSpeaker(data);
    }

    getSpeakerActor(speaker: Speaker): Actor | null {
        return ChatMessageApi.getSpeakerActor(speaker);
    }

    /**
     * @param  messageKey
     * @return the localized string or the key if no localization is found
     */
    localize(messageKey: string): string {
        //@ts-ignore
        return game.i18n.localize(messageKey);
    }

    /**
     * @param messageKey the key to an entry in the localization file
     * @param templateArgs the arguments to be inserted into the localized string
     */
    format(messageKey: string, templateArgs: Record<string, string>): string {
        //@ts-ignore
        return game.i18n.format(messageKey, templateArgs);
    }

    get chatMessageStyles(): typeof ChatMessageStyles {
        //@ts-ignore
        return CONST.CHAT_MESSAGE_STYLES;
    }

    get rollModes() {
        return CONFIG.ChatMessage.modes;
    }

    get currentUser(): User {
        //@ts-ignore
        return game.user;
    }

    get currentScene(): FoundryScene | null {
        //@ts-ignore
        return game.scenes.current ?? null;
    }

    get users(): User[] {
        //@ts-ignore
        return game.users;
    }
    get scenes(): Collection<FoundryScene> {
        //@ts-ignore
        return game.scenes;
    }

    get combats(): Collection<FoundryCombat> & { apps: InstanceType<typeof FoundryApplication>[] } {
        //@ts-ignore
        return game.combats;
    }

    get combat(): FoundryCombat | null {
        //@ts-ignore
        return game.combat;
    }

    get defeatedStatusId(): string {
        return CONFIG.specialStatusEffects.DEFEATED;
    }

    refreshCombatTracker(actors: ReadonlySet<Actor>): void {
        const tracker = ui.combat;
        if (tracker.rendered && tracker.viewed?.combatants.some((entry) => entry.actor && actors.has(entry.actor))) {
            void tracker.render({ parts: ["tracker"] });
        }
    }

    getCombatantForActor(actor: Actor): FoundryCombatant | null {
        // Unlinked tokens share the base actor's ID, but have independent effects and clocks.
        let match: FoundryCombatant | null = null;
        for (const combat of this.combats) {
            const combatant = combat.combatants.find((entry) => entry.actor === actor);
            if (!combatant) continue;
            if (combat.started && combat.isActive) return combatant;
            if (!match || (!match.combat.started && (combat.started || combat.isActive))) match = combatant;
        }
        return match;
    }

    getCombatForActor(actor: Actor): FoundryCombat | null {
        return this.getCombatantForActor(actor)?.combat ?? null;
    }

    getAllActors(): Actor[] {
        const actors = new Set(this.collections.actors);
        for (const scene of this.scenes) {
            for (const token of scene.tokens) {
                if (!token.actorLink && token.actor) actors.add(token.actor);
            }
        }
        return [...actors];
    }

    get queries() {
        return CONFIG.queries;
    }

    get socket(): Socket {
        //@ts-ignore
        return game.socket;
    }

    get hooks(): Hooks {
        //@ts-ignore
        return Hooks;
    }

    getItem(itemId: string): Item | undefined {
        //@ts-ignore
        return game.items.get(itemId);
    }

    getActor(actorId: string): Actor | undefined {
        //@ts-ignore
        return game.actors.get(actorId);
    }

    getToken(sceneId: string, tokenId: string): TokenDocument | undefined {
        //@ts-ignore
        return game.scenes.get(sceneId)?.tokens.get(tokenId);
    }

    getDocumentSource(doc: FoundryDocument): Readonly<{ system: Record<string, unknown> }> {
        // @ts-ignore — _source is Foundry-internal pristine source data. It should not be used.
        // Surfaced not on the public document type, but here to keep the cast inside the api isolation layer.
        return doc._source;
    }

    roll(damageFormula: string, data: Record<string, string> = {}, context: object = {}): FoundryRoll {
        //@ts-ignore
        return new Roll(damageFormula, data, context);
    }

    get rollInfra() {
        return {
            validate(formula: string): boolean {
                //@ts-ignore
                return Roll.validate(formula);
            },
            rollFromTerms(terms: FoundryRoll["terms"]): FoundryRoll {
                //@ts-ignore
                return Roll.fromTerms(terms);
            },
            plusTerm(): OperatorTerm {
                //@ts-ignore
                return new foundry.dice.terms.OperatorTerm({ operator: "+" });
            },
            minusTerm(): OperatorTerm {
                //@ts-ignore
                return new foundry.dice.terms.OperatorTerm({ operator: "-" });
            },
            numericTerm(number: number): NumericTerm {
                //@ts-ignore
                return new foundry.dice.terms.NumericTerm({ number });
            },
        };
    }

    get settings() {
        return {
            set(namespace: string, key: string, value: unknown): Promise<unknown> {
                // @ts-ignore
                return game.settings.set(namespace, key, value);
            },
            get<T>(
                namespace: string,
                key: string
            ): T extends typeof Number | typeof Boolean | typeof String ? SettingTypeMapper<T> : T {
                // @ts-ignore
                return game.settings.get(namespace, key);
            },
            register<T extends typeof Number | typeof Boolean | typeof String>(
                namespace: string,
                key: string,
                data: SettingsConfig<T>
            ): void {
                // @ts-ignore
                game.settings.register(namespace, key, data);
            },
        };
    }

    get keybindings() {
        return {
            get(namespace: string, action: string): KeybindingActionBinding[] {
                // @ts-ignore
                return game.keybindings.get(namespace, action);
            },
            register(namespace: string, action: string, data: KeybindingActionConfig) {
                // @ts-ignore
                game.keybindings.register(namespace, action, data);
            },
            async set(namespace: string, action: string, data: KeybindingActionBinding[]): Promise<unknown> {
                // @ts-ignore
                return game.keybindings.set(namespace, action, data);
            },
        };
    }

    getFolders(type: "Item" | "Actor" | "Scene" | null = null): Collection<Folder> {
        switch (type) {
            case "Actor":
                // @ts-ignore
                return game.actors.folders;
            case "Scene":
                // @ts-ignore
                return game.scenes.folders;
            case "Item":
                // @ts-ignore
                return game.items.folders;
            default:
                // @ts-ignore
                return game.folders;
        }
    }

    utils = {
        fromUUID(uuid: string): Promise<FoundryDocument | null> {
            // @ts-ignore
            return fromUuid(uuid);
        },
        fromUUIDSync(uuid: string): FoundryDocument | null {
            // @ts-ignore
            return fromUuidSync(uuid);
        },
        /**@deprecated will fail for classes*/
        deepClone<T extends object>(object: T): T {
            // @ts-ignore
            return foundry.utils.deepClone(object, { strict: true });
        },
        duplicate<T>(object: T): T {
            return JSON.parse(JSON.stringify(object)); //clone of foundry's duplicate method.
        },
        mergeObject<T extends object, U extends object>(
            original: T,
            other?: U,
            options?: MergeObjectOptions
        ): Partial<T> & Partial<U> {
            // @ts-ignore
            return foundry.utils.mergeObject(original, other, options);
        },

        enrichHtml(content: string, options?: { secrets: boolean; relativeTo: object }): Promise<string> {
            // @ts-ignore
            return foundry.applications.ux.TextEditor.implementation.enrichHTML(content, options);
        },
        buildFormData(form: HTMLFormElement, options?: object): foundry.applications.ux.FormDataExtended {
            // @ts-ignore
            return new foundry.applications.ux.FormDataExtended(form, options);
        },
        resolveProperty(object: object, path: string): unknown {
            // @ts-ignore
            return foundry.utils.getProperty(object, path);
        },
    } as const;

    collections = {
        get items(): Collection<Item> {
            // @ts-ignore
            return game.items;
        },
        get actors(): Collection<Actor> {
            // @ts-ignore
            return game.actors;
        },
        get packs(): CompendiumPacks {
            // @ts-ignore
            return game.packs;
        },
    };

    documents = {
        traverseEmbeddedDocuments(document: FoundryDocument): Iterable<[string, FoundryDocument]> {
            // @ts-ignore
            return document.traverseEmbeddedDocuments();
        },
    };

    sheets = {
        items: {
            register(scope: string, sheetClass: Function, options?: SheetRegistrationOptions): void {
                // @ts-ignore
                return Items.registerSheet(scope, sheetClass, options);
            },
            unregister(scope: string, sheetClass: Function, options?: SheetRegistrationOptions): void {
                // @ts-ignore
                return Items.unregisterSheet(scope, sheetClass, options);
            },
        },
        actors: {
            register(scope: string, sheetClass: Function, options?: SheetRegistrationOptions): void {
                // @ts-ignore
                return Actors.registerSheet(scope, sheetClass, options);
            },
            unregister(scope: string, sheetClass: Function, options?: SheetRegistrationOptions): void {
                // @ts-ignore
                return Actors.unregisterSheet(scope, sheetClass, options);
            },
        },
        activeEffects: {
            register(scope: string, sheetClass: Function, options?: SheetRegistrationOptions): void {
                // @ts-ignore
                return foundry.applications.apps.DocumentSheetConfig.registerSheet(
                    // @ts-ignore
                    ActiveEffect,
                    scope,
                    sheetClass,
                    options
                );
            },
            unregister(scope: string, sheetClass: Function, options?: SheetRegistrationOptions): void {
                // @ts-ignore
                return foundry.applications.apps.DocumentSheetConfig.unregisterSheet(
                    // @ts-ignore
                    ActiveEffect,
                    scope,
                    sheetClass,
                    options
                );
            },
        },
    };

    canvas = {
        animatePan(view: unknown): Promise<boolean> {
            // @ts-ignore
            return canvas.animatePan(view);
        },
    };
})();
