// Messages Chrome gives when it refuses to inject a script.
// Pages Chrome never lets an extension script (own pages, Web Store, network error pages).
export const RESTRICTED_ERROR = /chrome(-error)?:\/\/|chromewebdata|extensions gallery|error page|cannot be scripted/i;
// The click on the toolbar icon (activeTab) has not released this tab yet.
export const NEEDS_ACTIVATION = /cannot access contents|must request permission|activeTab/i;
