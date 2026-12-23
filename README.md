# MAV Control downloads

Release files the MAV Control app downloads, and the static site `prublyda.com` (GitHub Pages, branch `main`, root).

The routing server feed that lived in `latest/` and `releases/` is retired (2026-12-23). Its last release carried .NET 8, which no longer gets security fixes. Servers update from their registered feed instead.

## prublyda.com (coordinate links)

- `CNAME`, `.nojekyll` — Pages custom domain; Jekyll off so `.well-known` is served.
- `.well-known/assetlinks.json` (Android App Links) and `.well-known/apple-app-site-association` (iOS Universal Links): `REPLACE_WITH_*` placeholders must be filled (Apple Team ID, release certificate SHA-256) before links open the app.
- `map/index.html` — landing page for `https://prublyda.com/map?mgrs=...` shown when the app does not open.

Source copy and guide: `Tools/Distribution/links/` in MAV_Control. Keep the two in step.
