export class FoundryCombatTracker extends foundry.applications.sidebar.tabs.CombatTracker {
    protected override async _onRender(
        context: foundry.applications.types.ApplicationRenderContext,
        options: foundry.applications.sidebar.tabs.CombatTrackerRenderOptions
    ): Promise<void> {
        // Foundry 14 assumes updateCombat includes a delta for the viewed encounter.
        // Updates to other encounters still need rendering, but have no viewed turn to process.
        if (
            options.renderContext === "updateCombat" &&
            !options.renderData?.some((change) => change._id === this.viewed?.id)
        ) {
            await super._onRender(context, { ...options, renderContext: undefined });
        } else {
            await super._onRender(context, options);
        }
    }
}
