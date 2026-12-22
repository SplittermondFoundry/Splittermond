import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { passesEventually } from "../../util";
import { openModifierHelper } from "module/modifierHelper";
import { getElement, helperElement, change, selectModifier, draftAction } from "./support";

export function layoutTests({ it, expect }: QuenchBatchContext) {
    it("places the value above all filters for speed, defense tick cost and fumble result at wide and narrow widths", async () => {
        const input = document.createElement("input");
        const helper = openModifierHelper(
            { name: "Helper value order", uuid: "", actor: null, isOwner: false },
            null,
            () => input,
            { append: true }
        )!;
        try {
            await passesEventually(helperElement, 2000, 50);
            for (const path of ["item.defenseTickCost", "item.weaponspeed", "lowerfumbleresult"]) {
                await selectModifier(path, "[name=modifierValue]");
                const value = getElement<HTMLInputElement>(helper.element, "[name=modifierValue]");
                expect(helper.element.querySelectorAll("[name=modifierValue]")).to.have.length(1);
                for (const width of [760, 480]) {
                    helper.setPosition({ width, height: 860, top: 30, left: 30 });
                    const filters = [
                        ...helper.element.querySelectorAll<HTMLElement>(
                            ".modifier-helper-attributes > .modifier-helper-field-grid > .modifier-helper-control"
                        ),
                    ];
                    expect(filters.length).to.be.greaterThan(0);
                    for (const filter of filters) {
                        expect(value.getBoundingClientRect().bottom).to.be.at.most(filter.getBoundingClientRect().top);
                    }
                }
                const skill = path === "lowerfumbleresult" ? "firemagic" : "blades";
                change(helper.element, "[data-attribute=skill]", skill);
                change(helper.element, "[name=modifierValue]", "-3");
                expect(getElement<HTMLOutputElement>(helper.element, "output").value).to.equal(
                    `${path} skill="${skill}" -3`
                );
                expect(getElement<HTMLInputElement>(helper.element, "[name=modifierValue]")).to.equal(value);
            }
        } finally {
            await helper.close();
        }
    });

    it("shows at least six readable spell skills in the default-sized duration picker without covering the fixed result", async () => {
        const input = document.createElement("input");
        const helper = openModifierHelper(
            { name: "Helper readable spell skills", uuid: "", actor: null, isOwner: false },
            null,
            () => input,
            { append: true }
        )!;
        try {
            await passesEventually(helperElement, 2000, 50);
            await selectModifier("item.castDuration", "[data-attribute=unit]");
            helper.setPosition({ width: 760, height: 860, top: 30, left: 30 });
            const body = getElement<HTMLElement>(helper.element, ".modifier-helper-body");
            const skills = getElement<HTMLDetailsElement>(body, '[data-attribute-picker="skill"]');
            getElement<HTMLElement>(skills, "summary").click();
            expect(skills.querySelector("[data-category-heading]")).to.equal(null);
            expect(getElement<HTMLElement>(skills, '[data-picker-value="arcanelore"]').hidden).to.equal(false);
            await passesEventually(
                () => {
                    const list = getElement<HTMLElement>(skills, ".modifier-picker-list").getBoundingClientRect();
                    const popup = getElement<HTMLElement>(skills, ".modifier-picker-popup").getBoundingClientRect();
                    const options = [
                        ...skills.querySelectorAll<HTMLElement>('[data-picker-value]:not([data-picker-value=""])'),
                    ];
                    const visible = options.filter((option) => {
                        const bounds = option.getBoundingClientRect();
                        return bounds.top >= list.top - 1 && bounds.bottom <= list.bottom + 1;
                    });
                    expect(visible.length).to.be.at.least(6);
                    expect(parseFloat(getComputedStyle(visible[0]).fontSize)).to.be.at.least(14);
                    expect(visible[0].getBoundingClientRect().height).to.be.at.least(24);
                    expect(popup.top).to.be.at.least(body.getBoundingClientRect().top);
                    expect(popup.bottom).to.be.at.most(body.getBoundingClientRect().bottom);
                },
                2000,
                50
            );
        } finally {
            await helper.close();
        }
    });

    it("keeps header, result and footer visible while scrolling many feature rows and constrains their pickers", async () => {
        const input = document.createElement("input");
        const helper = openModifierHelper(
            { name: "Helper fixed layout", uuid: "", actor: null, isOwner: false },
            null,
            () => input,
            { append: true }
        )!;
        try {
            await passesEventually(helperElement, 2000, 50);
            await selectModifier("item.addFeature", "[data-attribute=feature]");
            for (let index = 0; index < 11; index++) await draftAction("addFeature");
            change(helper.element, "[data-attribute=feature]", "Scharf");
            change(helper.element, "[name=modifierValue]", "2");
            for (const row of helper.element.querySelectorAll<HTMLElement>("[data-feature-row]")) {
                const feature = getElement<HTMLElement>(row, '[data-attribute-picker="feature"]');
                expect(feature.parentElement!.querySelector(".modifier-helper-hint")).to.equal(null);
                change(row, "[data-attribute=feature]", "Kritisch");
                change(row, "[name=modifierValue]", "3");
            }
            for (const width of [760, 480]) {
                helper.setPosition({ width, height: 600, top: 30, left: 30 });
                const root = getElement<HTMLElement>(helper.element, ".modifier-helper-content");
                const body = getElement<HTMLElement>(root, ".modifier-helper-body");
                const header = getElement<HTMLElement>(root, ".modifier-helper-selection");
                const footer = getElement<HTMLElement>(root, ".form-footer");
                const bottom = getElement<HTMLElement>(root, ".modifier-helper-bottom");
                const preview = getElement<HTMLOutputElement>(bottom, "output");
                const bottomTop = bottom.getBoundingClientRect().top;
                const previewTop = preview.getBoundingClientRect().top;
                const headerTop = header.getBoundingClientRect().top;
                const footerTop = footer.getBoundingClientRect().top;
                expect(body.scrollHeight).to.be.greaterThan(body.clientHeight);
                expect(getComputedStyle(body).overflowY).to.equal("auto");
                expect(root.scrollHeight).to.be.at.most(root.clientHeight + 1);
                body.scrollTop = body.scrollHeight;
                body.dispatchEvent(new Event("scroll"));
                expect(header.getBoundingClientRect().top).to.equal(headerTop);
                expect(footer.getBoundingClientRect().top).to.equal(footerTop);
                expect(preview.getBoundingClientRect().top).to.equal(previewTop);
                expect(preview.scrollHeight).to.be.greaterThan(preview.clientHeight);
                expect(getComputedStyle(preview).overflowY).to.equal("auto");
                expect(preview.textContent).to.include('item.addFeature feature="Kritisch" +3');
                expect(body.getBoundingClientRect().top).to.be.at.least(header.getBoundingClientRect().bottom);
                expect(body.getBoundingClientRect().bottom).to.be.at.most(bottomTop);
                expect(footer.getBoundingClientRect().bottom).to.be.at.most(root.getBoundingClientRect().bottom + 1);
                for (const button of footer.querySelectorAll("button"))
                    expect(button.getBoundingClientRect().height).to.be.greaterThan(0);
                const main = getElement<HTMLDetailsElement>(root, ".modifier-picker-main");
                getElement<HTMLElement>(main, "summary").click();
                await passesEventually(
                    () =>
                        expect(
                            getElement<HTMLElement>(main, ".modifier-picker-popup").getBoundingClientRect().bottom
                        ).to.be.at.most(bottomTop),
                    2000,
                    50
                );
                getElement<HTMLElement>(main, "summary").click();
                const rows = [...root.querySelectorAll<HTMLElement>("[data-feature-row]")];
                const row = rows[rows.length - 1];
                const picker = getElement<HTMLDetailsElement>(row, '[data-attribute-picker="feature"]');
                getElement<HTMLElement>(picker, "summary").scrollIntoView({ block: "center" });
                getElement<HTMLElement>(picker, "summary").click();
                await passesEventually(
                    () => {
                        const popup = getElement<HTMLElement>(picker, ".modifier-picker-popup").getBoundingClientRect();
                        const anchor = getElement<HTMLElement>(picker, "summary").getBoundingClientRect();
                        const bounds = body.getBoundingClientRect();
                        expect(popup.height).to.be.closeTo(
                            Math.max(anchor.top - bounds.top - 4, bounds.bottom - anchor.bottom - 4),
                            1
                        );
                        expect(popup.top).to.be.at.least(body.getBoundingClientRect().top);
                        expect(popup.bottom).to.be.at.most(body.getBoundingClientRect().bottom);
                    },
                    2000,
                    50
                );
                getElement<HTMLElement>(picker, "summary").click();
            }
            await selectModifier("item.damage", "[data-attribute=features]");
            expect(getElement<HTMLElement>(helper.element, ".modifier-helper-body").scrollTop).to.equal(0);
        } finally {
            await helper.close();
        }
    });

    it("reveals selected features, grouped skills, modifiers and variants when their pickers reopen", async () => {
        const cases = [
            ['item.addFeature feature="Gehärtet" +1', '[data-attribute-picker="feature"]'],
            ['actor.skills skill="watermagic" +2', '[data-attribute-picker="skill"]'],
            ["watermagic +2", ".modifier-picker-main"],
            ["item.castDuration.multiplier 2", ".modifier-variant-picker"],
        ] as const;
        for (const [initial, selector] of cases) {
            const input = document.createElement("input");
            input.value = initial;
            const helper = openModifierHelper(
                { name: "Helper selected option", uuid: "", actor: null, isOwner: false },
                null,
                () => input
            )!;
            try {
                await passesEventually(() => expect(helper.rendered).to.equal(true), 2000, 50);
                helper.setPosition({ width: 640, height: 560, top: 30, left: 30 });
                const picker = getElement<HTMLDetailsElement>(helper.element, selector);
                const summary = getElement<HTMLElement>(picker, "summary");
                const list = getElement<HTMLElement>(picker, ".modifier-picker-list");
                const selected = getElement<HTMLElement>(picker, '[data-picker-value][aria-selected="true"]');
                const body = getElement<HTMLElement>(helper.element, ".modifier-helper-body");
                const scrollTop = body.scrollTop;
                const assertVisible = () => {
                    const bounds = selected.getBoundingClientRect();
                    const viewport = list.getBoundingClientRect();
                    expect(selected.hidden).to.equal(false);
                    expect(viewport.height).to.be.greaterThan(0);
                    expect(bounds.top).to.be.at.least(viewport.top - 1);
                    expect(bounds.bottom).to.be.at.most(viewport.bottom + 1);
                    const category =
                        selected.dataset.category ??
                        selected.closest<HTMLElement>("[data-choice-category]")?.dataset.choiceCategory;
                    const heading = [...list.querySelectorAll<HTMLElement>("[data-category-heading]")].find(
                        (entry) => entry.dataset.categoryHeading === category
                    );
                    if (heading) {
                        expect(heading.getAttribute("aria-expanded")).to.equal("true");
                        expect(bounds.top).to.be.at.least(heading.getBoundingClientRect().bottom - 1);
                    }
                    expect(body.scrollTop).to.equal(scrollTop);
                    expect(input.value).to.equal(initial);
                };
                summary.click();
                await passesEventually(assertVisible, 2000, 50);
                list.scrollTop = list.scrollHeight;
                summary.click();
                summary.click();
                await passesEventually(assertVisible, 2000, 50);
            } finally {
                await helper.close();
            }
        }
    });

    it("keeps sorting open and grows the picker with the application window", async () => {
        const input = document.createElement("input");
        input.value = "defense +2";
        const helper = openModifierHelper(
            { name: "Helper layout", uuid: "", actor: null, isOwner: false },
            null,
            () => input
        )!;
        try {
            await passesEventually(() => expect(helper.rendered).to.equal(true), 2000, 50);
            helper.setPosition({ width: 640, height: 480, top: 30, left: 30 });
            const picker = getElement<HTMLDetailsElement>(helper.element, ".modifier-picker-main");
            const popup = getElement<HTMLElement>(picker, ".modifier-picker-popup");
            expect(picker.open).to.equal(false);
            getElement<HTMLElement>(picker, "summary").click();
            const visibleHeadings = () =>
                [...picker.querySelectorAll<HTMLElement>("[data-category-heading]")]
                    .filter((heading) => !heading.hidden)
                    .map((heading) => heading.dataset.categoryHeading);
            expect(visibleHeadings()).to.deep.equal(["skills", "other"]);
            getElement<HTMLButtonElement>(picker, '[data-category-heading="skills"]').click();
            expect(visibleHeadings()).to.deep.equal(["skills", "general", "magic", "fighting", "other"]);
            getElement<HTMLButtonElement>(picker, '[data-category-heading="general"]').click();
            await passesEventually(
                () => {
                    expect(Number.parseFloat(popup.style.maxHeight)).to.be.greaterThan(100);
                    expect(popup.clientHeight).to.be.greaterThan(100);
                },
                2000,
                50
            );
            const initialSize = popup.getBoundingClientRect();
            helper.setPosition({ width: 760, height: 680 });
            await passesEventually(
                () => {
                    const size = popup.getBoundingClientRect();
                    expect(size.height).to.be.greaterThan(initialSize.height + 100);
                    expect(size.width).to.be.greaterThan(initialSize.width + 100);
                    expect(size.bottom).to.be.at.most(
                        getElement<HTMLElement>(helper.element, ".modifier-helper-content").getBoundingClientRect()
                            .bottom
                    );
                },
                2000,
                50
            );
            const magic = getElement<HTMLButtonElement>(picker, '[data-category-heading="magic"]');
            magic.click();
            expect(getComputedStyle(magic).position).to.equal("sticky");
            const categoryStyle = getComputedStyle(magic);
            const buttonStyle = getComputedStyle(getElement(helper.element, "[data-action=cancel]"));
            expect(categoryStyle.backgroundImage === buttonStyle.backgroundImage, "native category texture").to.equal(
                true
            );
            expect(categoryStyle.fontFamily).to.equal(buttonStyle.fontFamily);
            expect(categoryStyle.color).to.equal(buttonStyle.color);
            const list = getElement<HTMLElement>(picker, ".modifier-picker-list");
            const first = getElement<HTMLElement>(list, '[data-modifier-path="actor.skills.magic"]');
            expect(Math.abs(magic.getBoundingClientRect().top - list.getBoundingClientRect().top)).to.be.lessThan(2);
            expect(Math.abs(first.getBoundingClientRect().top - magic.getBoundingClientRect().bottom)).to.be.lessThan(
                2
            );
            const search = getElement<HTMLInputElement>(picker, "[name=modifierSearch]");
            search.focus();
            search.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
            getElement<HTMLInputElement>(picker, "[name=modifierSort][value=alphabetical]").closest("label")!.click();
            expect(picker.open).to.equal(true);
            expect(getElement<HTMLInputElement>(picker, "[name=modifierSort][value=alphabetical]").checked).to.equal(
                true
            );
            expect(getElement<HTMLInputElement>(helper.element, "[name=modifierValue]").value).to.equal("2");
            getElement<HTMLInputElement>(picker, "[name=modifierSort][value=category]").closest("label")!.click();
            getElement<HTMLButtonElement>(picker, '[data-category-heading="general"]').click();
            expect(
                getElement<HTMLButtonElement>(picker, '[data-category-heading="general"]').getAttribute("aria-expanded")
            ).to.equal("false");
            expect(getElement<HTMLElement>(picker, '[data-modifier-path="acrobatics"]').hidden).to.equal(true);
            expect(picker.open).to.equal(true);
        } finally {
            await helper.close();
        }
    });

    it("provides room for direct item functions and their variants with aligned draft controls at a narrow width", async () => {
        const input = document.createElement("input");
        const helper = openModifierHelper(
            { name: "Helper default layout", uuid: "", actor: null, isOwner: false },
            null,
            () => input,
            { append: true }
        )!;
        try {
            await passesEventually(helperElement, 2000, 50);
            const height = helper.element.getBoundingClientRect().height;
            expect(getElement<HTMLDetailsElement>(helperElement(), ".modifier-picker-main").open).to.equal(true);
            getElement<HTMLButtonElement>(helperElement(), '[data-category-heading="other"]').click();
            const list = getElement<HTMLElement>(helperElement(), ".modifier-picker-main .modifier-picker-list");
            await passesEventually(() => expect(list.clientHeight).to.be.greaterThan(240), 2000, 50);
            expect(list.querySelector('[data-modifier-path="item"]')).to.equal(null);
            const itemFunctions = [...list.querySelectorAll<HTMLElement>('[data-modifier-path^="item."]')];
            expect(itemFunctions).to.have.length(6);
            expect(itemFunctions.every((option) => !option.hidden)).to.equal(true);
            await selectModifier("item.castDuration", '[data-path-parent="item.castDuration"]');
            getElement<HTMLElement>(helperElement(), '[data-path-parent="item.castDuration"]').click();
            const variants = getElement<HTMLElement>(helperElement(), ".modifier-variant-picker .modifier-picker-list");
            await passesEventually(
                () => {
                    expect(variants.clientHeight).to.be.greaterThan(0);
                    expect(variants.scrollHeight).to.be.at.most(variants.clientHeight + 1);
                },
                2000,
                50
            );
            expect(helper.element.getBoundingClientRect().height).to.equal(height);
            expect(height).to.be.at.least(Math.min(700, window.innerHeight - 32));
            helper.setPosition({ width: 480 });
            const buttons = [...helper.element.querySelectorAll<HTMLButtonElement>(".form-footer button")];
            expect(buttons).to.have.length(3);
            const addBounds = buttons[0].getBoundingClientRect();
            buttons.forEach((button) => {
                expect(button.getBoundingClientRect().height).to.equal(addBounds.height);
                expect(button.scrollWidth).to.be.at.most(button.clientWidth);
            });
        } finally {
            await helper.close();
        }
    });
}
