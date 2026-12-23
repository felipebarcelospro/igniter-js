import type { FC } from "hono/jsx";
import type { IgniterPageLayoutProps } from "../types/page.interface";

export const DefaultGlobalPageLayout: FC<IgniterPageLayoutProps> = ({
  children,
  metadata,
}) => (
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      {metadata.title ? <title>{metadata.title}</title> : null}
      {metadata.description ? (
        <meta name="description" content={metadata.description} />
      ) : null}
      <style>{`
        body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 2rem; background: #fafafa; color: #111; }
        main { max-width: 960px; margin: 0 auto; }
      `}</style>
    </head>
    <body>
      <main>{children}</main>
    </body>
  </html>
);
