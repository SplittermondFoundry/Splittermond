import type TokenActionBar from "module/apps/token-action-bar/token-action-bar";
import sinon, { type SinonSandbox } from "sinon";

declare const game: { splittermond: { tokenActionBar: TokenActionBar } };

export function withTokenActionBar(test: (bar: TokenActionBar, sandbox: SinonSandbox) => Promise<void>) {
    return async () => {
        const bar = game.splittermond.tokenActionBar;
        const wasRendered = bar.rendered;
        const sandbox = sinon.createSandbox();
        try {
            await test(bar, sandbox);
        } finally {
            sandbox.restore();
            if (wasRendered) await bar.render(true);
            else await bar.close();
        }
    };
}
