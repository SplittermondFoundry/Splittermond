import { describe, it } from "mocha";
import { expect } from "chai";
import sinon from "sinon";
import TickBarHud from "../../../../../module/apps/tick-bar-hud/tick-bar-hud";
import { createHtml } from "__tests__/handlebarHarness";
import { JSDOM } from "jsdom";
import { foundryUISelectors, initMaxWidthTransitionForTickBarHud } from "module/apps/tick-bar-hud/tickBarResizing";
import { addNewCombatant, createCombat } from "./tickBarHudTestHelpers";
import { foundryApi } from "module/api/foundryApi";

import { expectEventually } from "../../../testUtils";

class TestResizeObserver implements ResizeObserver {
    static readonly callbacks = new WeakMap<Element, () => void>();
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
        TestResizeObserver.callbacks.set(target, () => this.callback([], this));
    }
    unobserve() {}
    disconnect() {}
}

async function setupTickBarHud() {
    const underTest = new TickBarHud();
    // @ts-expect-error options are readonly
    underTest.options = TickBarHud.DEFAULT_OPTIONS;

    const context = await underTest._prepareContext({ parts: [] });
    // Mirror Foundry's production structure: the sidebar and control panel are
    // document-level siblings of the tick bar HUD application.
    const html = `
      <div id="ui-left-column-1" style="width: 200px; height: 100vh; position: absolute; left: 0; top: 0;"></div>
      <div id="tick-bar-hud-application">
        ${createHtml("./templates/apps/tick-bar-hud.hbs", context)}
      </div>
      <div id="sidebar" style="width: 200px; height: 100vh; position: absolute; left: 0; top: 0;">
        <menu>
        <li>
            <button data-action="tab"></button>
            </li>
        <li>
            <button class="collapse" data-action="toggleState">Toggle</button>
            </li>
        </menu>
        <div id="sidebar-content"></div>
      </div>
      `;
    const dom = new JSDOM(html);
    Object.assign(dom.window, { ResizeObserver: TestResizeObserver });
    // @ts-expect-error element is readonly
    underTest.element = dom.window.document.querySelector("#tick-bar-hud-application") as HTMLElement;

    return { underTest, dom };
}

describe("tick-bar-resizing", () => {
    let sandbox: sinon.SinonSandbox;
    let requestAnimationFrameStub: sinon.SinonStub;

    let underTest: TickBarHud;
    let dom: JSDOM;
    const originalGlobals = new Map<string, PropertyDescriptor | undefined>();

    function mockGlobal(
        name: "window" | "MutationObserver" | "requestAnimationFrame" | "cancelAnimationFrame",
        value: unknown
    ) {
        const original = Object.getOwnPropertyDescriptor(globalThis, name);
        originalGlobals.set(name, original);
        Object.defineProperty(globalThis, name, {
            value,
            writable: true,
            configurable: original?.configurable ?? true,
        });
    }

    beforeEach(async () => {
        sandbox = sinon.createSandbox();
        const combat = createCombat(sandbox, { isActive: true, started: true });
        addNewCombatant(sandbox, combat, { initiative: 10, visible: true, name: "Fighter" });

        sandbox.stub(foundryApi, "combats").get(() => [combat]);
        sandbox.stub(foundryApi, "currentScene").get(() => ({ id: "sceneId" }));
        requestAnimationFrameStub = sandbox.stub().returns(1);

        ({ underTest, dom } = await setupTickBarHud());
        mockGlobal("window", dom.window);
        mockGlobal("MutationObserver", dom.window.MutationObserver);
        mockGlobal("requestAnimationFrame", requestAnimationFrameStub);
    });

    afterEach(() => {
        sandbox.restore();
        dom?.window.close();
        for (const [name, original] of originalGlobals) {
            if (original) Object.defineProperty(globalThis, name, original);
            else Reflect.deleteProperty(globalThis, name);
        }
        originalGlobals.clear();
    });

    function runFrame() {
        expect(requestAnimationFrameStub.callCount, "one pending frame").to.equal(1);
        const callback = requestAnimationFrameStub.firstCall.firstArg;
        requestAnimationFrameStub.resetHistory();
        callback();
    }

    describe("initMaxWidthTransitionForTickBarHud", () => {
        it("recalculates the available space when the window resizes", () => {
            const sidebar = dom.window.document.querySelector("#sidebar")!;
            const bounds = sandbox.stub(sidebar, "getBoundingClientRect").returns(new dom.window.DOMRect(1252, 0, 348));
            const bar = underTest.element.querySelector<HTMLElement>(".tick-bar-hud")!;
            initMaxWidthTransitionForTickBarHud(underTest);
            runFrame();
            const initialWidth = parseFloat(bar.style.maxWidth);

            bounds.returns(new dom.window.DOMRect(1202, 0, 348));
            dom.window.dispatchEvent(new dom.window.Event("resize"));
            runFrame();

            expect(parseFloat(bar.style.maxWidth)).to.equal(initialWidth - 50);
        });

        it("should initialize mutation observer for sidebar changes", () => {
            const sidebar = underTest.element.ownerDocument.querySelector(foundryUISelectors.sidebar) as HTMLElement;

            const observeStub = sandbox.stub(dom.window.MutationObserver.prototype, "observe");

            initMaxWidthTransitionForTickBarHud(underTest);

            expect(observeStub.firstCall?.firstArg).to.equal(sidebar);
            expect(observeStub.firstCall?.lastArg).to.deep.equal({
                attributes: true,
                attributeFilter: ["class", "style"],
            });
        });

        it("should reposition after timeout", () => {
            const leftColumn = underTest.element.ownerDocument.querySelector(
                foundryUISelectors.controlPanel
            ) as HTMLElement;
            const sidebar = underTest.element.ownerDocument.querySelector(foundryUISelectors.sidebar) as HTMLElement;
            const tickBarElement = underTest.element.querySelector(".tick-bar-hud") as HTMLElement;
            sandbox.stub(leftColumn, "getBoundingClientRect").returns({ right: 250 } as DOMRect);
            const sidebarRectStub = sandbox.stub(sidebar, "getBoundingClientRect").returns({ left: 400 } as DOMRect);
            const setTimeoutStub = sandbox.stub(dom.window, "setTimeout");

            initMaxWidthTransitionForTickBarHud(underTest);
            runFrame();
            expect(tickBarElement.style.maxWidth).to.equal("120px");

            sidebarRectStub.returns({ left: 800 } as DOMRect);
            expect(setTimeoutStub.getCalls().map((call) => call.args[1])).to.deep.equal([300, 800]);
            setTimeoutStub.secondCall.firstArg();
            runFrame();

            expect(tickBarElement.style.maxWidth).to.equal("520px");
        });
    });

    describe("positionTickBarHudBetweenElements", () => {
        it("should calculate correct max width when all elements present", async () => {
            const leftColumn = underTest.element.ownerDocument.querySelector(
                foundryUISelectors.controlPanel
            ) as HTMLElement;
            const sidebar = underTest.element.ownerDocument.querySelector(foundryUISelectors.sidebar) as HTMLElement;
            const tickBarElement = underTest.element.querySelector(".tick-bar-hud") as HTMLElement;

            sandbox.stub(leftColumn, "getBoundingClientRect").returns({ right: 250 } as DOMRect);
            sandbox.stub(sidebar, "getBoundingClientRect").returns({ left: 800 } as DOMRect);

            initMaxWidthTransitionForTickBarHud(underTest);

            await expectEventually(() => requestAnimationFrameStub.called);

            runFrame();

            expect(tickBarElement.style.maxWidth).to.equal("520px");
        });

        it("should handle missing sidebar element gracefully", () => {
            const sidebar = underTest.element.ownerDocument.querySelector(foundryUISelectors.sidebar) as HTMLElement;
            sidebar.remove();

            initMaxWidthTransitionForTickBarHud(underTest);
            expect(runFrame).not.to.throw();
        });

        it("should handle missing tick bar element gracefully", () => {
            const tickBarElement = underTest.element.querySelector(".tick-bar-hud") as HTMLElement;
            tickBarElement.remove();

            const consoleWarnStub = sandbox.spy(console, "warn");

            initMaxWidthTransitionForTickBarHud(underTest);
            runFrame();

            expect(consoleWarnStub.firstCall?.firstArg).to.include("Could not find necessary Foundry UI elements");
        });

        it("should handle missing left column element gracefully", () => {
            underTest.element.ownerDocument.querySelector(foundryUISelectors.controlPanel)!.remove();
            const bar = underTest.element.querySelector<HTMLElement>(".tick-bar-hud")!;
            const consoleWarnStub = sandbox.spy(console, "warn");

            initMaxWidthTransitionForTickBarHud(underTest);
            runFrame();

            expect(consoleWarnStub.firstCall?.firstArg).to.include("Could not find necessary Foundry UI elements");
            expect(bar.style.maxWidth).to.equal("");
        });
    });

    describe("sidebar interactions", () => {
        for (const action of ["toggleState", "tab"]) {
            it(`follows the actual width change after ${action} without delayed retries`, () => {
                const sidebar = dom.window.document.querySelector("#sidebar")!;
                const bounds = sandbox
                    .stub(sidebar, "getBoundingClientRect")
                    .returns(new dom.window.DOMRect(1552, 0, 48));
                initMaxWidthTransitionForTickBarHud(underTest);
                runFrame();

                const clock = sandbox.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

                sidebar.querySelector<HTMLButtonElement>(`[data-action=${action}]`)!.click();
                bounds.returns(new dom.window.DOMRect(1252, 0, 348));
                TestResizeObserver.callbacks.get(sidebar)!();
                runFrame();
                clock.runAll();

                expect(requestAnimationFrameStub.called, "no delayed retries").to.be.false;
            });
        }

        it("leaves the tick bar alone when switching tabs without resizing", () => {
            const sidebar = dom.window.document.querySelector("#sidebar")!;
            sidebar.querySelector("#sidebar-content")!.classList.add("expanded");
            initMaxWidthTransitionForTickBarHud(underTest);
            runFrame();

            const clock = sandbox.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

            sidebar.querySelector<HTMLButtonElement>("[data-action=tab]")!.click();
            clock.runAll();

            expect(requestAnimationFrameStub.called).to.be.false;
        });
    });

    describe("sidebar resize observer", () => {
        it("follows late expansion and collapse without a click or window resize", () => {
            const sidebar = dom.window.document.querySelector("#sidebar")!;
            const bounds = sandbox
                .stub(sidebar, "getBoundingClientRect")
                .returns(new dom.window.DOMRect(1552, 0, 48, 1000));
            const bar = underTest.element.querySelector<HTMLElement>(".tick-bar-hud")!;
            initMaxWidthTransitionForTickBarHud(underTest);
            const resize = TestResizeObserver.callbacks.get(sidebar)!;
            runFrame();
            const collapsedWidth = parseFloat(bar.style.maxWidth);

            bounds.returns(new dom.window.DOMRect(1252, 0, 348, 1000));
            resize();
            runFrame();
            expect(parseFloat(bar.style.maxWidth), "expanded sidebar takes 300 px").to.equal(collapsedWidth - 300);

            bounds.returns(new dom.window.DOMRect(1552, 0, 48, 1000));
            resize();
            runFrame();
            expect(parseFloat(bar.style.maxWidth), "collapsed sidebar releases the space").to.equal(collapsedWidth);
        });

        it("keeps a single observation across renders and ignores unchanged widths", () => {
            const sidebar = dom.window.document.querySelector("#sidebar")!;
            const bounds = sandbox
                .stub(sidebar, "getBoundingClientRect")
                .returns(new dom.window.DOMRect(1252, 0, 348, 1000));
            const hooks = sandbox.spy(foundryApi.hooks, "on");
            const observe = sandbox.spy(TestResizeObserver.prototype, "observe");
            initMaxWidthTransitionForTickBarHud(underTest);
            runFrame();
            const rendered = hooks.withArgs("splittermond.tickBarHudRendered").firstCall.args[1];
            const bar = underTest.element.querySelector<HTMLElement>(".tick-bar-hud")!;
            const initialWidth = bar.style.maxWidth;
            bar.style.maxWidth = "";
            rendered(underTest);
            expect(bar.style.maxWidth, "render restores the width immediately").to.equal(initialWidth);
            rendered(underTest);

            bounds.returns(new dom.window.DOMRect(1252, 0, 348, 900));
            TestResizeObserver.callbacks.get(sidebar)!();

            expect(observe.calledOnceWith(sidebar), "only the outer sidebar is observed once").to.be.true;
            expect(requestAnimationFrameStub.called, "height-only changes require no positioning").to.be.false;
        });

        it("ignores sidebar and window changes and releases the render hook after close", async () => {
            const listeners = sandbox.spy(underTest, "addEventListener");
            const disconnect = sandbox.spy(TestResizeObserver.prototype, "disconnect");
            sandbox.stub(foundryApi.hooks, "on").returns(42);
            const off = sandbox.stub(foundryApi.hooks, "off");
            initMaxWidthTransitionForTickBarHud(underTest);
            runFrame();

            for (const listener of listeners.withArgs("close").getCalls()) {
                listener.args[1](new dom.window.Event("close"));
            }
            dom.window.dispatchEvent(new dom.window.Event("resize"));
            dom.window.document.querySelector("#sidebar")!.classList.add("changed");
            await new Promise<void>((resolve) => dom.window.queueMicrotask(resolve));

            expect(disconnect.calledOnce, "stopped observing sidebar size").to.be.true;
            expect(requestAnimationFrameStub.called, "closed HUD ignores later changes").to.be.false;
            expect(off.calledOnceWithExactly("splittermond.tickBarHudRendered", 42)).to.be.true;
        });

        it("cancels the pending frame and both startup retries on early close", () => {
            const listeners = sandbox.spy(underTest, "addEventListener");
            const timers = sandbox.stub(dom.window, "setTimeout");
            timers.onFirstCall().returns(2);
            timers.onSecondCall().returns(3);
            const clear = sandbox.spy(dom.window, "clearTimeout");
            const cancel = sandbox.spy();
            mockGlobal("cancelAnimationFrame", cancel);
            initMaxWidthTransitionForTickBarHud(underTest);

            for (const listener of listeners.withArgs("close").getCalls()) {
                listener.args[1](new dom.window.Event("close"));
            }

            expect(cancel.calledOnceWithExactly(1)).to.be.true;
            expect(clear.calledWith(2) && clear.calledWith(3)).to.be.true;
        });
    });

    describe("sidebar mutation observer", () => {
        for (const attribute of ["class", "style"]) {
            it(`repositions once for a sidebar ${attribute} change and a simultaneous resize`, async () => {
                const sidebar = dom.window.document.querySelector("#sidebar")!;
                const bounds = sandbox
                    .stub(sidebar, "getBoundingClientRect")
                    .returns(new dom.window.DOMRect(1252, 0, 348));
                const bar = underTest.element.querySelector<HTMLElement>(".tick-bar-hud")!;
                initMaxWidthTransitionForTickBarHud(underTest);
                runFrame();
                const initialWidth = parseFloat(bar.style.maxWidth);

                sidebar.setAttribute(attribute, attribute === "class" ? "changed" : "width: 350px");
                await new Promise<void>((resolve) => dom.window.queueMicrotask(resolve));
                expect(requestAnimationFrameStub.calledOnce, "attribute change schedules positioning").to.be.true;
                bounds.returns(new dom.window.DOMRect(1250, 0, 350));
                TestResizeObserver.callbacks.get(sidebar)!();
                runFrame();

                expect(parseFloat(bar.style.maxWidth)).to.equal(initialWidth - 2);
            });
        }

        it("ignores changes to the tick bar itself", async () => {
            const bar = underTest.element.querySelector<HTMLElement>(".tick-bar-hud")!;
            initMaxWidthTransitionForTickBarHud(underTest);
            runFrame();

            bar.style.maxWidth = "500px";
            await new Promise<void>((resolve) => dom.window.queueMicrotask(resolve));

            expect(requestAnimationFrameStub.called).to.be.false;
        });
    });
});
