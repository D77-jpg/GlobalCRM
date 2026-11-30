/**
 * Dialog —— 模态框（发送开发信、导入向导、客户表单都基于它）
 */
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useWorkspacePage } from '@/components/workspace/workspace-context';

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>): React.JSX.Element {
  const scope = useWorkspacePage();
  const [localOpen, setLocalOpen] = React.useState(props.defaultOpen ?? false);
  return <DialogPrimitive.Root {...props} {...(scope ? { modal: false, open: scope.visible && (props.open ?? localOpen), onOpenChange: next => { setLocalOpen(next); props.onOpenChange?.(next); } } : {})} />;
}
const DialogTrigger = DialogPrimitive.Trigger;
function DialogPortal(props: React.ComponentProps<typeof DialogPrimitive.Portal>): React.JSX.Element {
  const scope = useWorkspacePage();
  return <DialogPrimitive.Portal {...props} container={scope?.layer ?? props.container} />;
}
const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      [
        'fixed inset-0 z-50 bg-slate-950/35',
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
      ].join(' '),
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = 'DialogOverlay';

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    /** 隐藏右上角关闭按钮（例如强制用户走完导入流程） */
    hideClose?: boolean;
  }
>(({ className, children, hideClose = false, ...props }, ref) => {
  const scope = useWorkspacePage();
  return (
  <DialogPortal>
    {scope && <div aria-hidden className="fixed inset-0 bg-slate-950/20" />}
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      data-ui="dialog"
      className={cn(
        [
          'fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2',
          'flex-col gap-4 overflow-hidden rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-pop)] duration-200 sm:p-5',
          'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
        ].join(' '),
        className,
      )}
      {...props}
      onInteractOutside={event => {
        if (scope) event.preventDefault();
        props.onInteractOutside?.(event);
      }}
    >
      {children}
      {!hideClose && (
        <DialogPrimitive.Close
          className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground ring-offset-background transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1 disabled:pointer-events-none sm:right-2.5 sm:top-2.5"
          aria-label="关闭"
        >
          <X className="h-4 w-4" />
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPortal>
); });
DialogContent.displayName = 'DialogContent';

/** 头部：标题 + 描述，右侧留出关闭按钮的位置 */
function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return <div className={cn('flex flex-col gap-1.5 pr-8 text-left', className)} {...props} />;
}

function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn('flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-end', className)}
      {...props}
    />
  );
}

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-[0.9375rem] font-semibold leading-snug tracking-[-0.01em]', className)}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('text-[0.8125rem] leading-relaxed text-muted-foreground', className)} {...props} />
));
DialogDescription.displayName = 'DialogDescription';

/** 可滚动的正文区：长表单 / 导入预览用它避免撑破视口 */
const DialogBody = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn('-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1', className)} {...props} />
));
DialogBody.displayName = 'DialogBody';

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogBody,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
