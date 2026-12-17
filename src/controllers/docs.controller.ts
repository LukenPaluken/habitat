import { NextResponse } from "next/server";
import { openApiDocument } from "@/lib/openapi";

// CONTROLLER layer: the API documentation (OpenAPI + Swagger UI).

// GET /api/openapi.json
export async function spec() {
  return NextResponse.json(openApiDocument);
}

// Swagger UI from its official npm bundle on a CDN: no extra dependency in the
// app, and it reads the spec above.
const SWAGGER_UI = "https://unpkg.com/swagger-ui-dist@5.17.14";

// GET /api/docs
export async function ui() {
  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Habitat API · Swagger</title>
    <link rel="stylesheet" href="${SWAGGER_UI}/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger"></div>
    <script src="${SWAGGER_UI}/swagger-ui-bundle.js" crossorigin></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: "/api/openapi.json",
        dom_id: "#swagger",
        withCredentials: true,
        docExpansion: "list",
      });
    </script>
  </body>
</html>`;
  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
