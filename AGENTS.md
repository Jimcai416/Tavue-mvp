# Tavue development

- Reproduce a reported failure and add a regression case when practical. Check the cause against code or measurements. Report assumptions, observed results and any untested paths separately.
- Use Node 24 and run `npm run check:menu` for menu, account routing, translation, scan or release changes. This offline suite uses synthetic menus and stubbed inference. Keep it free of credentials, user photos, network calls and paid inference. Add new menu regressions to tests/menu.test.mjs.
- Keep preview data separate from final dishes, orders, prices and dietary evidence. Preserve variants, printed modifiers, original names and currencies. Never infer allergen safety from missing data. Do not silently drop rows or return untranslated placeholders as successful translations to improve timing.
- For performance changes, compare the same fixtures, route, page count and cache state. Record first preview, first translation, total latency and completeness. Do not log personal data, menu contents, images or tokens.
- Preserve the paper menu and Muffin design. For UI changes check small and expanded iOS layouts, light and dark themes, long translations and gesture handling. Report real-device checks separately from automated tests.
- Preserve guest access, Fast Scan quotas, authentication, consent and production routing. Keep signing credentials out of source control. Automated QA must never upload a build, change production services or submit an App Store release.
