import { NextResponse } from "next/server";
import { openApiDocument } from "@/lib/openapi/featured";

// CONTROLLER layer: serves the API documentation.
//
//   GET /api/openapi.json   the OpenAPI document
//   GET /api/docs           Swagger UI reading it

// Pinned to an exact version on purpose (a floating one could change under us).
const SWAGGER_UI_VERSION = "5.17.14";

export function openApi(): NextResponse {
  return NextResponse.json(openApiDocument);
}

export function swaggerUi(): NextResponse {
  const cdn = `https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_UI_VERSION}`;
  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <title>Habitat · API de créditos y destacados</title>
    <link rel="stylesheet" href="${cdn}/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="${cdn}/swagger-ui-bundle.js"></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: "/api/openapi.json",
        dom_id: "#swagger-ui",
        deepLinking: true,
      });
    </script>
  </body>
</html>`;

  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
