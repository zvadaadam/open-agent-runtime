export function renderConsoleShell(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Open Agent Workflow Console</title>
    <style>
      :root {
        color-scheme: light;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: #f8fafc;
        color: #111827;
      }
      body {
        margin: 0;
      }
      main {
        min-height: 100vh;
        display: grid;
        place-items: center;
        padding: 24px;
      }
      section {
        width: min(760px, 100%);
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        background: #ffffff;
        box-shadow: 0 18px 48px rgb(15 23 42 / 0.08);
        padding: 24px;
      }
      h1 {
        margin: 0 0 8px;
        font-size: 24px;
        line-height: 1.2;
      }
      p {
        margin: 0;
        color: #4b5563;
        line-height: 1.55;
      }
      code {
        border: 1px solid #e5e7eb;
        border-radius: 6px;
        background: #f9fafb;
        padding: 2px 6px;
      }
    </style>
  </head>
  <body>
    <main>
      <section>
        <h1>Open Agent Workflow Console</h1>
        <p>The local run API is available here. Run the product console with <code>node --run console:dev</code> or <code>node --run console:build</code> from the repository while the CLI package is being wired to ship compiled console assets.</p>
      </section>
    </main>
  </body>
</html>`;
}
