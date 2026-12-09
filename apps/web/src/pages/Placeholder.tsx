import type { ReactNode } from "react";
import { type FilledName, Icon } from "../icons";
import { SearchAction, TopBar } from "../shell/Shell";

/** Vorläufige Seite: Titel und ein trockener Hinweis, bis die Etappe sie baut */
export function Placeholder({
  title,
  icon = "folder",
  text = "Kommt mit einer der nächsten Etappen.",
  back,
  search,
  children,
}: {
  title: string;
  icon?: FilledName;
  text?: string;
  back?: string | (() => void);
  search?: boolean;
  children?: ReactNode;
}) {
  return (
    <>
      <TopBar
        title={title}
        back={back}
        long={Boolean(back)}
        action={search ? <SearchAction /> : undefined}
      />
      {children}
      <div className="empty glass card">
        <Icon name={icon} />
        <span>{text}</span>
      </div>
    </>
  );
}
