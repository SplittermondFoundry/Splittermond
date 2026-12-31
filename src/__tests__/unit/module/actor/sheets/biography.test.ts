import { expect } from "chai";
import { JSDOM } from "jsdom";
import sinon from "sinon";
import SplittermondActor from "module/actor/actor";
import SplittermondActorSheet from "module/actor/sheets/actor-sheet";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import { foundryApi } from "module/api/foundryApi";
import { createHtml } from "../../../../handlebarHarness";
import type { BiographyTemplateData } from "module/actor/sheets/biographyTemplateInterface";

describe("Biography editor", () => {
    const characterDetails: NonNullable<BiographyTemplateData["characterDetails"]> = [
        {
            name: "system.appearance.hairColor",
            label: "splittermond.biographyDetails.hairColor",
            value: 'weißblond "<hell>"',
        },
        { name: "system.appearance.eyeColor", label: "splittermond.biographyDetails.eyeColor", value: "blau" },
        { name: "system.appearance.skinColor", label: "splittermond.biographyDetails.skinColor", value: "hell" },
        { name: "system.appearance.height", label: "splittermond.biographyDetails.height", value: "1,92 m" },
        { name: "system.appearance.weight", label: "splittermond.biographyDetails.weight", value: "70 kg" },
        { name: "system.birthplace", label: "splittermond.biographyDetails.birthplace", value: "Tairion" },
    ];
    const editor = { target: "system.biography", value: "<p>Geschichte</p>", content: "<p>Geschichte</p>" };
    const tabs = { editor: { id: "editor", cssClass: "active" } };

    for (const isOwner of [true, false]) {
        it(`only prepares and renders read-only notes for owners (isOwner=${isOwner})`, async () => {
            const sandbox = sinon.createSandbox();
            try {
                const actor = sandbox.createStubInstance(SplittermondActor);
                Object.defineProperty(actor, "isOwner", { value: isOwner });
                sandbox.stub(foundryApi.utils, "mergeObject").callsFake((a, b) => ({ ...a, ...b }));
                sandbox.stub(foundryApi, "localize").callsFake((key) => key);
                const enrich = sandbox.stub(foundryApi.utils, "enrichHtml").resolves("<p>Geheimnis</p>");
                sandbox.stub(SplittermondActorSheet.prototype, "_prepareContext").resolves({
                    system: { appearance: {}, experience: {}, notes: "Notiztext" },
                    items: [],
                    editable: false,
                    attacks: [],
                    activeDefense: { defense: [], mindresist: [], bodyresist: [] },
                    combatTabs: { tabs: [], initial: "" },
                    editor,
                    tabs,
                });
                const sheet = new SplittermondCharacterSheet({ document: actor });

                const context = await sheet._prepareContext();
                const html = createHtml("templates/sheets/editor.hbs", context);

                expect(html).to.include("Geschichte");
                expect(html).not.to.include("prose-mirror");
                expect(enrich.called).to.equal(isOwner);
                expect(html.includes("Geheimnis")).to.equal(isOwner);
                expect(html.includes("splittermond.notes")).to.equal(isOwner);
                if (!isOwner) {
                    expect(context.system).not.to.have.property("notes");
                    expect(context).not.to.have.property("characterNotes");
                }
            } finally {
                sandbox.restore();
            }
        });
    }

    it("offers a separate notes editor even when an owner's notes are empty", () => {
        const document = new JSDOM(
            createHtml("templates/sheets/editor.hbs", {
                characterDetails,
                characterNotes: { value: "", content: "" },
                editor,
                tabs,
                editable: true,
            })
        ).window.document;

        expect(document.querySelector("prose-mirror[name='system.notes']")?.getAttribute("value")).to.equal("");
        expect(document.querySelector("prose-mirror[name='system.biography']")?.textContent).to.include("Geschichte");
    });

    it("renders editable character details with escaped values alongside the biography", () => {
        const document = new JSDOM(
            createHtml("templates/sheets/editor.hbs", {
                characterDetails,
                editor,
                tabs,
                editable: true,
            })
        ).window.document;

        for (const field of characterDetails) {
            const input = document.querySelector<HTMLInputElement>(`input[name='${field.name}']`);
            expect(input?.value, field.name).to.equal(field.value);
            expect(input?.closest("label")?.textContent).to.include(field.label);
        }
        expect(document.querySelector("prose-mirror")?.getAttribute("name")).to.equal("system.biography");
        expect(document.querySelectorAll("section.tab")).to.have.length(1);
        expect(document.querySelector("hell")).to.be.null;
    });

    it("shows character details without editable controls to a read-only viewer", () => {
        const document = new JSDOM(
            createHtml("templates/sheets/editor.hbs", {
                characterDetails,
                editor: { ...editor, content: "<p>Geschichte</p><p>Ein weiterer Absatz</p>" },
                tabs,
                editable: false,
            })
        ).window.document;

        for (const field of characterDetails) expect(document.body.textContent).to.include(field.value);
        expect(document.querySelector("input, prose-mirror")).to.be.null;
        expect(document.querySelector("p")?.textContent).to.equal("Geschichte");
        expect(document.querySelector("section")?.children).to.have.length(2);
        expect(document.querySelector("section > :last-child")?.children).to.have.length(2);
    });

    it("keeps the shared editor usable without character details", () => {
        const document = new JSDOM(
            createHtml("templates/sheets/editor.hbs", {
                editor,
                tabs,
                editable: true,
            })
        ).window.document;

        expect(document.querySelector("input, .character-details")).to.be.null;
        expect(document.querySelector("prose-mirror")?.textContent).to.include("Geschichte");
    });
});
