# Browser CSS 404 analysis

## Root cause category

**D — Test coverage gap.** The user's Chrome tab referenced `/_next/static/css/app/layout.css`, which returned 404. At inspection time `.next/static/css/app/` contained no CSS file even though the Next dev process still served page HTML. We cannot prove what removed the generated file; earlier concurrent dev processes sharing `.next` are a plausible cause, not a confirmed cause of this instance.

## Why the prior checks missed it

TypeScript and disposable SQLite workflow tests do not request Next static assets. The earlier visual check used a separate in-app browser when CSS happened to render and did not check the Chrome tab's stylesheet response. The existing verification spec already warned about this failure class, but its check was not executed before reporting completion.

## Recovery and evidence

The single running TraceFlow server was stopped, the generated `.next` directory was cleared, and one `pnpm dev` process was started. Chrome `/ask` then showed the intended styled layout. `node scripts/check-dev-css.mjs` fetched the stylesheet linked by the rendered page and passed with HTTP 200 and 90,860 CSS bytes.

## Prevention

The stylesheet check is now an executable script and a mandatory UI verification step in the frontend and verification specs. UI completion should report the browser and time of inspection and should not infer static asset health from typecheck or server-rendered HTML. If CSS fails, recover the dev process before testing behavior.
