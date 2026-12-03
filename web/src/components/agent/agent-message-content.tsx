import * as React from 'react';
import Markdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { businessPath } from '../../lib/workspace-model';

export interface AgentMessageContentProps {
  content: string;
  onNavigateInternal?: (path: string) => void;
}

function buildComponents(onNavigateInternal?: (path: string) => void): Components {
  return {
    table: ({ children }) => (
      <div className="agent-message-table" role="region" aria-label="回复中的表格" tabIndex={0}>
        <table>{children}</table>
      </div>
    ),
    a: ({ children, href }) => {
      if (!href) return <span>{children}</span>;
      const internal = onNavigateInternal ? businessPath(href) : null;
      if (internal && onNavigateInternal) {
        return (
          <a
            href={internal}
            data-workspace-link="true"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              onNavigateInternal(internal);
            }}
          >
            {children}
          </a>
        );
      }
      return (
        <a href={href} target={href.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">
          {children}
        </a>
      );
    },
    // Model replies are text; keep image descriptions without requesting remote assets.
    img: ({ alt }) => <span className="text-muted-foreground">{alt ? `[图片：${alt}]` : '[图片]'}</span>,
  };
}

export function AgentMessageContent({ content, onNavigateInternal }: AgentMessageContentProps): React.JSX.Element {
  const components = React.useMemo(() => buildComponents(onNavigateInternal), [onNavigateInternal]);
  return (
    <div className="agent-message-content">
      <Markdown remarkPlugins={[remarkGfm]} components={components} skipHtml>{content}</Markdown>
    </div>
  );
}
