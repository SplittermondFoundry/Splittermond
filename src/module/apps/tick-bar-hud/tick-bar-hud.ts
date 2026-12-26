import { FoundryDragDrop } from "../../api/Application";
import { TickBarHudTemplateData } from "./templateInterface";
import { closestData } from "../../data/ClosestDataMixin";
import { foundryApi } from "../../api/foundryApi";
import {
    type ApplicationContextOptions,
    ApplicationOptions,
    type ApplicationRenderContext,
    SplittermondApplication,
    TEMPLATE_BASE_PATH,
} from "../../data/SplittermondApplication";
import SplittermondActor from "../../actor/actor";
import type { VirtualToken } from "../../combat/VirtualToken";
import { snapToInteger } from "../../combat/statusEventSchedule";
import { initMaxWidthTransitionForTickBarHud } from "./tickBarResizing";
import type { FoundryCombat, FoundryCombatant } from "module/api/foundryTypes";
import type SplittermondItem from "module/item/item";
import { combatantIsPaused, combatantsAddedHook, CombatPauseType } from "module/combat";
import type SplittermondCombat from "module/combat/combat";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";

const maximumTickSpan = 1000;

function markerTick(token: VirtualToken, index: number) {
    return Math.ceil(snapToInteger(token.startTick + index * token.interval));
}

type CombatantWithActor = FoundryCombatant & { actor: SplittermondActor };

export default class TickBarHud extends SplittermondApplication {
    viewed: SplittermondCombat | null = null;
    viewedTick: number = 0;
    currentTick: number = 0;
    maxTick: number = 0;
    minTick: number = 0;
    _dragOverTimeout: number = 0;
    _clickTime: number = 0;
    dragDrop: FoundryDragDrop[] = [];

    static PARTS = {
        app: {
            template: `${TEMPLATE_BASE_PATH}/apps/tick-bar-hud.hbs`,
        },
    };
    static DEFAULT_OPTIONS = {
        id: "tick-bar-hud",
        classes: ["splittermond", "tick-bar-hud"],
        window: {
            frame: false,
            popOut: false,
            minimizable: false,
            resizable: false,
        },
        popOut: false,
        dragDrop: [
            {
                dragSelector: ".tick-bar-hud-combatant-list-item",
                dropSelector: [".tick-bar-hud-tick", ".tick-bar-hud-nav-btn"],
            },
        ],
    };

    constructor(options: ApplicationOptions = {}) {
        super(options);
    }

    get combats(): SplittermondCombat[] {
        const currentScene = foundryApi.currentScene;
        return foundryApi.combats.filter(
            (c: FoundryCombat) => c.scene === null || c.scene === currentScene
        ) as SplittermondCombat[];
    }

    get firstApplicableCombat(): SplittermondCombat | null {
        const combats = this.combats;
        //Finds the first active combat or the first combat if none is active. Null if no combats exist
        return combats.length ? combats.find((c) => c.isActive) || combats[0] : null;
    }

    async _prepareContext(
        options: ApplicationContextOptions
    ): Promise<TickBarHudTemplateData & ApplicationRenderContext> {
        const data: TickBarHudTemplateData & ApplicationRenderContext = {
            ...(await super._prepareContext(options)),
            ticks: [],
            wait: [],
            keepReady: [],
        };

        //saveguard against a botched calculation in a previous call
        const firstApplicableCombat = this.firstApplicableCombat;
        if (isNaN(this.viewedTick)) {
            this.viewedTick = 0;
        }

        const followCurrentTick = firstApplicableCombat !== this.viewed || this.currentTick === this.viewedTick;
        this.viewed = firstApplicableCombat;
        if (this.viewed && this.viewed.started) {
            const combat = this.viewed;
            this.currentTick = Math.round(combat?.currentTick ?? 0);

            if (isNaN(this.currentTick)) {
                this.currentTick = 0;
            }

            if (followCurrentTick || this.viewedTick < this.currentTick) {
                this.viewedTick = this.currentTick;
            }

            const statusOnCombatants = combat.combatants.contents
                .filter(
                    (c): c is CombatantWithActor =>
                        c.actor instanceof SplittermondActor &&
                        c.visible &&
                        !c.isDefeated &&
                        (c.isOwner || (!c.hidden && !c.token?.hidden))
                )
                .map((combatant) => ({
                    combatant,
                    virtualTokens: combatant.actor.getVirtualStatusTokens(this.currentTick),
                }));

            const iniData = combat.turns
                .filter((combatant) => "initiative" in combatant)
                .filter((combatant) => combatant.initiative != null && !combatant.isDefeated)
                .map((combatant) => Math.round(combatant.initiative ?? 0))
                .filter((initiative) => initiative < 9999);
            this.minTick = Math.min(...iniData);
            if (!Number.isFinite(this.minTick) || this.minTick < -100) {
                this.minTick = Number.isSafeInteger(combat.round) && combat.round < 9999 ? combat.round : -20;
            }
            // Bound the number of rendered cells, not the absolute initiative of a long combat.
            const limit = this.minTick + maximumTickSpan;
            this.maxTick = Math.min(limit, Math.max(Math.max(...iniData) + 25, this.minTick + 25, 50));
            for (const token of statusOnCombatants.flatMap(({ virtualTokens }) => virtualTokens)) {
                const next = markerTick(token, token.completed ?? 0);
                if (next > limit) continue;
                const last = markerTick(token, token.times - 1);
                this.maxTick = Math.max(this.maxTick, Math.min(last + 25, limit));
            }
            for (let tickNumber = this.minTick; tickNumber <= this.maxTick; tickNumber++) {
                data.ticks.push({
                    tickNumber: tickNumber,
                    isCurrentTick: this.currentTick == tickNumber,
                    combatants: [],
                    statusEffects: [],
                });
            }

            for (const c of combat.turns) {
                if (c.initiative == null || c.isDefeated || !c.visible) continue;

                if (combatantIsPaused(c)) {
                    const combatantData = {
                        id: c.id,
                        name: c.name,
                        img: c.img,
                        active: false,
                        owner: c.isOwner,
                        defeated: c.isDefeated,
                        hidden: c.hidden && !c.isOwner,
                        initiative: c.initiative,
                        hasRolled: true,
                    };
                    if (combatantData.hidden) continue;

                    if (c.initiative === CombatPauseType.wait) {
                        data.wait.push(combatantData);
                    }

                    if (c.initiative === CombatPauseType.keepReady) {
                        data.keepReady.push(combatantData);
                    }

                    continue;
                }

                data.ticks
                    .find((t) => t.tickNumber == Math.round(c.initiative ?? 0))
                    ?.combatants.push({
                        id: c.id,
                        name: c.name,
                        img: c.img,
                        active: c === combat.combatant,
                        owner: c.isOwner,
                        defeated: c.isDefeated,
                        hidden: c.hidden && !c.isOwner,
                        initiative: c.initiative,
                        hasRolled: c.initiative !== null,
                    });
            }

            for (const { combatant, virtualTokens } of statusOnCombatants) {
                for (const token of virtualTokens) {
                    for (let index = token.completed ?? 0; index < token.times; index++) {
                        const onTick = markerTick(token, index);
                        if (onTick > this.maxTick) break;
                        const occurrence = token.times > 1 ? ` #${index + 1}` : "";
                        data.ticks[onTick - this.minTick]?.statusEffects.push({
                            id: combatant.id,
                            owner: combatant.owner,
                            active: false,
                            img: token.img || combatant.img,
                            description: token.description,
                            name: token.statusId
                                ? `${combatant.name} - ${token.name} ${token.level}${occurrence}`
                                : `${combatant.name} - ${token.name}`,
                        });
                    }
                }
            }
        } else {
            this.viewedTick = this.currentTick = 0;
        }

        return data;
    }

    private animateMouseMovement(event: Event, animation: (e: HTMLElement) => Keyframe[] | PropertyIndexedKeyframes) {
        const target = event.currentTarget as HTMLElement;
        const childElements = Array.from(target.children).slice(1) as HTMLElement[]; // :not(:first-child)
        childElements.forEach((child) => child.animate(animation(child), { duration: 200, fill: "forwards" }));
    }

    async _onRender(context: any, options: any): Promise<void> {
        await super._onRender(context, options);
        this.dragDrop = this.dragDrop.length > 0 ? this.dragDrop : this.createDragDropHandlers(); //lazy init
        this.dragDrop.forEach((d) => d.bind(this.element));
        console.debug("Splittermond | Bound DragDrop handlers for Tick Bar HUD");
        // Listeners and UI logic
        const html = this.element;
        html.querySelectorAll(".tick-bar-hud-combatant-list").forEach((list) => {
            let zIndexCounter = list.children.length - 1;
            Array.from(list.children).forEach((child) => {
                (child as HTMLElement).style.zIndex = zIndexCounter.toString();
                zIndexCounter--;
            });
            list.addEventListener("mouseenter", (event) => {
                this.animateMouseMovement(event, (child) => [
                    { marginTop: child.style.marginTop || "0px" },
                    { marginTop: "5px" },
                ]);
            });
            list.addEventListener("mouseleave", (event) => {
                this.animateMouseMovement(event, (child) => [
                    { marginTop: child.style.marginTop || "5px" },
                    { marginTop: "-38px" },
                ]);
            });
        });
        console.debug("Splittermond | Bound hover animations for Tick Bar HUD combatant lists");
        html.querySelectorAll(".tick-bar-hud-nav-btn").forEach((btn) => {
            btn.addEventListener("click", (event) => {
                let action = closestData(event.currentTarget as HTMLElement, "action");
                let ticksElem = html.querySelector(".tick-bar-hud-ticks") as HTMLElement;
                let inView = ticksElem ? ticksElem.offsetWidth / 72 : 0;
                let step = Math.ceil(inView / 2);
                if (action == "next-ticks") {
                    this.viewedTick = (this.viewedTick ?? 0) + step;
                }
                if (action == "previous-ticks") {
                    this.viewedTick = (this.viewedTick ?? 0) - step;
                }
                if ((this.viewedTick ?? 0) < (this.currentTick ?? 0)) {
                    this.viewedTick = this.currentTick;
                }
                if ((this.viewedTick ?? 0) + Math.floor(inView) > (this.maxTick ?? 0)) {
                    this.viewedTick = (this.maxTick ?? 0) - Math.floor(inView) + 1;
                }
                let offset = (this.viewedTick - this.currentTick) * 72;
                this.moveScrollbar(offset);
            });
        });
        console.debug("Splittermond | Bound click handlers for Tick Bar HUD navigation buttons");
        let offset = (this.viewedTick - this.currentTick) * 72;
        html.querySelectorAll(".tick-bar-hud-ticks:not(.tick-bar-hud-ticks-special)").forEach((ticks) => {
            Array.from(ticks.children).forEach((child) => {
                (child as HTMLElement).style.left = -offset + "px";
            });
        });
        console.debug("Splittermond | Set initial position for Tick Bar HUD ticks");
        html.querySelectorAll(".tick-bar-hud-combatant-list-item").forEach((item) => {
            item.addEventListener("mouseenter", (event) => {
                const combatant = this.viewed?.combatants.get(
                    (event.currentTarget as HTMLElement).dataset.combatantId!
                );
                const token = combatant?.token?.object;
                if (token && !token.controlled) token._onHoverIn(event);
            });
            item.addEventListener("mouseleave", (event) => {
                const combatant = this.viewed?.combatants.get(
                    (event.currentTarget as HTMLElement).dataset.combatantId!
                );
                const token = combatant?.token?.object;
                if (token) token._onHoverOut(event);
            });
        });
        console.debug("Splittermond | Bound hover handlers for Tick Bar HUD combatant list items");
        html.querySelectorAll(".tick-bar-hud-combatant-list-item").forEach((item) => {
            item.addEventListener("click", (event) => {
                const combatant = this.viewed?.combatants.get(
                    (event.currentTarget as HTMLElement).dataset.combatantId!
                );
                const token = combatant?.token;
                if (
                    token === null ||
                    !combatant?.actor?.testUserPermission(foundryApi.currentUser, "OBSERVED", { exact: false })
                )
                    return;
                const now = Date.now();
                const dt = now - this._clickTime;
                this._clickTime = now;
                if (dt <= 250) return token?.actor?.sheet.render(true);
                if (token === undefined) {
                    return foundryApi.warnUser("COMBAT.CombatantNotInScene", { name: combatant?.name });
                }
                if (token.object) {
                    token.object.control({ releaseOthers: true });
                    return foundryApi.canvas.animatePan({ x: token.x, y: token.y });
                }
            });
        });
        console.debug("Splittermond | Bound click handlers for Tick Bar HUD combatant list items");
        html.querySelectorAll(".tick-bar-hud-combatant-list-item").forEach((item) => {
            item.addEventListener("dragstart", () => {
                html.querySelectorAll(".tick-bar-hud-tick-special-no-data").forEach((el) => {
                    const element = el as HTMLElement;
                    element.animate(
                        [
                            { width: element.style.width || "0px", opacity: parseFloat(element.style.opacity || "0") },
                            { width: "128px", opacity: 1 },
                        ],
                        { duration: 200, fill: "forwards" }
                    );
                });
            });
            item.addEventListener("dragend", () => {
                html.querySelectorAll(".tick-bar-hud-tick-special-no-data").forEach((el) => {
                    const element = el as HTMLElement;
                    element.animate(
                        [
                            {
                                width: element.style.width || "128px",
                                opacity: parseFloat(element.style.opacity || "1"),
                            },
                            { width: "0px", opacity: 0 },
                        ],
                        { duration: 200, fill: "forwards" }
                    );
                });
            });
        });
        console.debug("Splittermond | Bound drag handlers for Tick Bar HUD combatant list items");
        if (this.currentTick === this.viewedTick) {
            this.withPresentPreviousTickButton((button) => {
                button.style.width = "0px";
                button.style.marginLeft = "-10px";
                button.style.opacity = "0";
            });
            console.debug("Splittermond | Hid previous tick button on Tick Bar HUD");
        }
        foundryApi.hooks.call("splittermond.tickBarHudRendered", this);
    }

    private get previousTickButton(): HTMLButtonElement | null {
        return this.element.querySelector('.tick-bar-hud-nav-btn[data-action="previous-ticks"]');
    }

    private withPresentPreviousTickButton(action: (button: HTMLButtonElement) => void) {
        const button = this.previousTickButton;
        if (button) {
            return action(button);
        }
    }

    _canDragStart(): boolean {
        return true;
    }

    _canDragDrop(): boolean {
        return true;
    }

    private createDragDropHandlers(): FoundryDragDrop[] {
        return (this.options.dragDrop as Record<string, unknown>[]).map((d) => {
            d.permissions = {
                dragstart: this._canDragStart.bind(this),
                drop: this._canDragDrop.bind(this),
            };
            d.callbacks = {
                dragstart: this._onDragStart.bind(this),
                dragover: this._onDragOver.bind(this),
                drop: this._onDrop.bind(this),
            };
            return new FoundryDragDrop(d);
        });
    }

    _onDragStart(event: DragEvent): void {
        const element = event.currentTarget as HTMLElement;
        if (element.classList.contains("tick-bar-hud-status-effect-list-item")) {
            event.dataTransfer!.effectAllowed = "none";
            return;
        }

        // Set effectAllowed and ensure it's properly configured
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            // Also set a drag image if needed for better visual feedback
            const dragImage = element.cloneNode(true) as HTMLElement;
            dragImage.style.opacity = "0.8";
            event.dataTransfer.setDragImage(dragImage, 0, 0);
        }

        const combatantId = closestData(element, "combatant-id");
        event.dataTransfer!.setData(
            "text/plain",
            JSON.stringify({
                type: "Combatant",
                combatantId: combatantId,
            })
        );
    }

    _onDrop(event: DragEvent): void {
        if (!this.viewed) return;
        const element = event.currentTarget as HTMLElement;
        const tick = closestData(element, "tick");
        const data = JSON.parse(event.dataTransfer!.getData("text/plain"));
        if (tick !== undefined && data.type === "Combatant") {
            const combatant = this.viewed.combatants.get(data.combatantId);
            if (combatant && combatant.isOwner) {
                if (combatant.initiative === CombatPauseType.keepReady) {
                    this.viewed.setInitiative(data.combatantId, tick, true);
                } else {
                    this.viewed.setInitiative(data.combatantId, tick);
                }
            }
        }
    }

    _onDragOver(event: DragEvent): void {
        const targetElement = event.currentTarget as HTMLElement;
        const action = closestData(targetElement, "action");
        const now = Date.now();
        if (action && now - this._dragOverTimeout > 300) {
            this._dragOverTimeout = now;
            const parentElement = targetElement.parentElement;
            if (!parentElement) {
                console.warn(`Splittermond | Somehow drag element ${targetElement.outerHTML} has no parent`);
                return;
            }
            const tickElement = parentElement?.querySelector(".tick-bar-hud-ticks")!.getBoundingClientRect().width ?? 0;
            const inView = tickElement / 72;
            const step = 1;
            if (action === "next-ticks") {
                this.viewedTick = this.viewedTick + step;
            }
            if (action === "previous-ticks") {
                this.viewedTick = this.viewedTick - step;
            }
            if (this.viewedTick && this.currentTick && this.viewedTick < this.currentTick) {
                this.viewedTick = this.currentTick;
            }
            if (this.viewedTick && this.maxTick && this.viewedTick + Math.floor(inView) > this.maxTick) {
                this.viewedTick = this.maxTick - Math.floor(inView) + 1;
            }
            const offset = (this.viewedTick - this.currentTick) * 72;
            this.moveScrollbar(offset);
        }
    }

    private moveScrollbar(offset: number) {
        const scrollElement = this.element.querySelector(".tick-bar-hud-ticks-scroll") as HTMLElement;
        if (scrollElement) {
            scrollElement.animate([{ left: scrollElement.style.left || "0px" }, { left: -offset + "px" }], {
                duration: 200,
                fill: "forwards",
            });
        }

        this.withPresentPreviousTickButton((previousTickButton) => {
            if (this.currentTick === this.viewedTick) {
                const buttonOpacity = parseFloat(previousTickButton.style.opacity || "1");
                if (buttonOpacity === 1) {
                    previousTickButton.animate(
                        [
                            {
                                width: previousTickButton.style.width || "32px",
                                marginLeft: previousTickButton.style.marginLeft || "10px",
                                opacity: buttonOpacity,
                            },
                            { width: "0px", marginLeft: "-10px", opacity: 0 },
                        ],
                        { duration: 100, fill: "forwards" }
                    );
                }
            } else {
                const buttonOpacity = parseFloat(previousTickButton.style.opacity || "0");
                if (buttonOpacity === 0) {
                    previousTickButton.animate(
                        [
                            {
                                width: previousTickButton.style.width || "0px",
                                marginLeft: previousTickButton.style.marginLeft || "-10px",
                                opacity: buttonOpacity,
                            },
                            { width: "32px", marginLeft: "10px", opacity: 1 },
                        ],
                        { duration: 100, fill: "forwards" }
                    );
                }
            }
        });
    }
}

/**
 * Initializer for the Tick Bar HUD application.
 * Needs to be called in the 'ready' hook
 */
export function initTickBarHud(splittermond: Record<string, unknown>) {
    const tickBarHud = new TickBarHud();
    splittermond.tickBarHud = tickBarHud;
    foundryApi.combats.apps.push(tickBarHud);

    function renderForActiveCombatant(combatant: FoundryCombatant) {
        if (tickBarHud.combats.find((c) => c.isActive && c === combatant.combat)) {
            tickBarHud.render(true);
        }
    }
    function renderForEffectChange(document: SplittermondItem | FoundryActiveEffect) {
        const actor = document.actor;
        if (!actor) return;
        if (document.documentName === "Item" && document.type !== "statuseffect" && !document.effects.size) return;
        const combatant = foundryApi.combat?.combatants.find((c) => c.actor === actor);
        if (combatant) {
            renderForActiveCombatant(combatant);
        }
    }
    // The encounter controls update combat documents without rendering, then render the tracker.
    foundryApi.hooks.on("renderCombatTracker", ({ viewed }: { viewed: FoundryCombat | null }) => {
        if (viewed && viewed !== tickBarHud.viewed && viewed === tickBarHud.firstApplicableCombat) {
            void tickBarHud.render();
        }
    });
    combatantsAddedHook.subscribe((combat: SplittermondCombat) => {
        if (combat === tickBarHud.viewed) void tickBarHud.render();
    });
    foundryApi.hooks.on("updateCombatant", renderForActiveCombatant);
    foundryApi.hooks.on("deleteCombatant", renderForActiveCombatant);
    foundryApi.hooks.on("updateItem", renderForEffectChange);
    foundryApi.hooks.on("deleteItem", renderForEffectChange);
    foundryApi.hooks.on("createItem", renderForEffectChange);
    function renderForEffect(effect: FoundryActiveEffect, options?: { render?: boolean }) {
        if (options?.render !== false) renderForEffectChange(effect);
    }
    foundryApi.hooks.on("createActiveEffect", renderForEffect);
    foundryApi.hooks.on(
        "updateActiveEffect",
        (effect: FoundryActiveEffect, _changes: object, options: { render?: boolean }) =>
            renderForEffect(effect, options)
    );
    foundryApi.hooks.on("deleteActiveEffect", renderForEffect);
    foundryApi.hooks.on("updateWorldTime", () => {
        if (tickBarHud.viewed?.started) void tickBarHud.render(true);
    });

    return tickBarHud.render(true).then(() => initMaxWidthTransitionForTickBarHud(tickBarHud));
}
