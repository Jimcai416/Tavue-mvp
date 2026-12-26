const fs = require("node:fs");
const path = require("node:path");

const args = process.argv.slice(2);
const preserveScanner = args.includes("--preserve-scanner");
const outputDir = args.find((arg) => !arg.startsWith("--")) || "dist";
const indexPath = path.resolve(outputDir, "index.html");
let html = fs.readFileSync(indexPath, "utf8");

if (preserveScanner && !html.includes('id="tavue-visual-viewport"')) {
  throw new Error("--preserve-scanner requires an exported Tavue scanner HTML shell");
}
if (!preserveScanner) {
html = html.replace(
  /content="width=device-width, initial-scale=1, shrink-to-fit=no"/,
  'content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"'
);

html = html.replace(
  "</head>",
  `  <meta name="color-scheme" content="light" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="description" content="Translate menus, see every dish and order with confidence using Tavue." />
    <meta name="apple-mobile-web-app-title" content="Tavue" />
    <meta property="og:title" content="Tavue — Visual Menu" />
    <meta property="og:description" content="Translate menus, see every dish and order with confidence." />
    <meta property="og:type" content="website" />
    <style id="tavue-web-shell">
      html, body, #root {
        height: var(--tavue-viewport-height, 100dvh) !important;
        min-height: 0 !important;
        max-height: var(--tavue-viewport-height, 100dvh);
        width: 100%;
        max-width: 100%;
        background-color: #F7F3EE;
      }
      html, body {
        margin: 0;
        overflow-x: hidden;
        overscroll-behavior-y: none;
      }
      body {
        -webkit-text-size-adjust: 100%;
      }
      #tavue-app-shell {
        height: var(--tavue-viewport-height, 100dvh);
        max-height: var(--tavue-viewport-height, 100dvh);
      }
      body > div:not(#root) [role="dialog"] {
        top: var(--tavue-viewport-offset-top, 0px) !important;
        bottom: auto !important;
        left: var(--tavue-viewport-offset-left, 0px) !important;
        right: auto !important;
        height: var(--tavue-viewport-height, 100dvh) !important;
        max-height: var(--tavue-viewport-height, 100dvh);
        width: var(--tavue-viewport-width, 100vw) !important;
        max-width: var(--tavue-viewport-width, 100vw);
        overflow-x: hidden;
      }
      #tavue-order-backdrop {
        min-width: 0 !important;
        width: 100% !important;
        max-width: 100% !important;
        box-sizing: border-box;
      }
      #tavue-order-sheet {
        min-width: 0 !important;
        width: 100% !important;
        max-width: min(640px, 100%) !important;
        box-sizing: border-box;
      }
      @media (hover: none) and (pointer: coarse) {
        #tavue-app-shell {
          width: 100vw !important;
          max-width: none !important;
        }
      }
    </style>
    <script id="tavue-visual-viewport">
      (() => {
        const root = document.documentElement;
        let frame = 0;

        const applyViewport = () => {
          frame = 0;
          const viewport = window.visualViewport;
          const height = viewport?.height || window.innerHeight;
          const width = viewport?.width || document.documentElement.clientWidth || window.innerWidth;
          const offsetTop = viewport?.offsetTop || 0;
          const offsetLeft = viewport?.offsetLeft || 0;
          if (height > 0) {
            root.style.setProperty("--tavue-viewport-height", Math.round(height) + "px");
          }
          if (width > 0) {
            root.style.setProperty("--tavue-viewport-width", Math.round(width) + "px");
          }
          root.style.setProperty("--tavue-viewport-offset-top", Math.round(offsetTop) + "px");
          root.style.setProperty("--tavue-viewport-offset-left", Math.round(offsetLeft) + "px");
        };

        const scheduleViewport = () => {
          if (frame) return;
          frame = window.requestAnimationFrame(applyViewport);
        };

        const resetHorizontalScroll = () => {
          document.documentElement.scrollLeft = 0;
          if (document.body) document.body.scrollLeft = 0;
        };

        applyViewport();
        resetHorizontalScroll();
        window.addEventListener("resize", scheduleViewport, { passive: true });
        window.addEventListener("orientationchange", () => {
          resetHorizontalScroll();
          scheduleViewport();
        }, { passive: true });
        window.addEventListener("pageshow", () => {
          resetHorizontalScroll();
          scheduleViewport();
        }, { passive: true });
        window.visualViewport?.addEventListener("resize", scheduleViewport, { passive: true });
        window.visualViewport?.addEventListener("scroll", scheduleViewport, { passive: true });
        document.addEventListener("visibilitychange", () => {
          if (!document.hidden) {
            resetHorizontalScroll();
            scheduleViewport();
          }
        });
      })();
    </script>
  </head>`
);


}

// The scanner keeps its Expo shell and asset URLs under the same origin,
// so camera permissions, local scan history and settings survive the move.
const distPath = path.dirname(indexPath);
const scannerPath = path.join(distPath, "try");
const landingPath = path.join(distPath, "tavue-landing");
const projectPath = path.resolve(__dirname, "..");
fs.mkdirSync(scannerPath, { recursive: true });
fs.mkdirSync(landingPath, { recursive: true });
fs.writeFileSync(path.join(scannerPath, "index.html"), html);

const copyAsset = (source, target) =>
  fs.copyFileSync(path.join(projectPath, source), path.join(landingPath, target));
copyAsset("web/landing.css", "landing.css");
copyAsset("assets/brand/tavue-symbol-flat.svg", "symbol.svg");
copyAsset("web/example-duck.jpg", "dish.jpg");
copyAsset("web/sans.woff2", "sans.woff2");
copyAsset("node_modules/@expo-google-fonts/dm-sans/LICENSE_FONT", "sans-license.txt");
copyAsset("web/editorial.woff2", "editorial.woff2");
copyAsset("web/editorial-italic.woff2", "editorial-italic.woff2");
copyAsset("node_modules/@expo-google-fonts/cormorant-garamond/LICENSE_FONT", "editorial-license.txt");

const base = (process.env.TAVUE_WEB_BASE_URL || "").trim().replace(/\/+$/, "");
const landing = fs.readFileSync(path.join(projectPath, "web", "landing.html"), "utf8");
fs.writeFileSync(indexPath, landing.replaceAll("__WEB_BASE__", base));

// A landing-only release must not update the separately shipped web scanner.
// Reuse the public, content-addressed production bundle only for explicitly
// marked Workers builds. Normal Expo exports and Pages continue unchanged.
if (!base && !preserveScanner && process.env.WORKERS_CI === "1") {
  const { execFileSync } = require("node:child_process");
  const title = execFileSync("git", ["log", "-1", "--format=%s"], {encoding: "utf8"});
  if (title.includes("[landing-only]")) {
    const { createHash } = require("node:crypto");
    const digest = data => createHash("sha256").update(data).digest("hex");
    const get = (pathname, expected) => {
      const bytes = execFileSync("curl", [
        "-fsS", "--retry", "2", "--max-time", "40",
        "https://tavue.tavuelabs.com" + pathname,
      ], {maxBuffer: 10 * 1024 * 1024});
      if (digest(bytes) !== expected) throw new Error("Review changed scanner asset before deploying: " + pathname);
      return bytes;
    };
    const shell = get("/try/", "e64e8dc49847b9c3d38a308229768f95463c4d95d080cfc4a8fc5aac432fa122");
    const bundle = "/_expo/static/js/web/index-f3b7bffa807e7412f749c84ecd991b1b.js";
    if (!shell.includes(bundle)) throw new Error("Unexpected production scanner script");
    const script = get(bundle, "e548b1c409759c30e828f5fda6e19fd75ea0355463470a119116ad54327e2fb0");
    fs.mkdirSync(path.dirname(path.join(distPath, bundle)), {recursive: true});
    fs.writeFileSync(path.join(distPath, bundle), script);
    const icon = path.join(distPath, "assets/assets/brand/tavue-icon-tile.cbd9f16f86029768671849303b8647eb.png");
    fs.mkdirSync(path.dirname(icon), {recursive: true});
    fs.copyFileSync(path.join(projectPath, "assets/brand/tavue-icon-tile.png"), icon);
    fs.writeFileSync(path.join(scannerPath, "index.html"), shell);
  }
}
