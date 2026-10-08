import { useState } from "react";
import { AlertCircle, HelpCircle, Send } from "lucide-react";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

interface ClarificationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  originalQuery: string;
  clarificationQuestions: string[];
  missingInfo: string[];
  onConfirm: (clarifiedQuery: string) => void;
  onCancel: () => void;
}

/**
 * 问题澄清弹窗
 * 
 * 当用户问题信息不完整时，弹出此弹窗引导用户补充信息。
 * 用户可以查看缺失信息、回答澄清问题，并编辑完善后的问题。
 */
export function ClarificationDialog({
  open,
  onOpenChange,
  originalQuery,
  clarificationQuestions,
  missingInfo,
  onConfirm,
  onCancel,
}: ClarificationDialogProps) {
  const [clarifiedQuery, setClarifiedQuery] = useState(originalQuery);

  const handleConfirm = () => {
    onConfirm(clarifiedQuery);
    onOpenChange(false);
  };

  const handleCancel = () => {
    onCancel();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-primary" />
            <DialogTitle>问题确认</DialogTitle>
          </div>
          <DialogDescription>
            为了给你更准确的回答，请补充以下信息
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* 原始问题 */}
          <div className="rounded-lg border bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground mb-1">你的问题：</p>
            <p className="text-sm">{originalQuery}</p>
          </div>

          {/* 缺失信息提示 */}
          {missingInfo.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                <AlertCircle className="h-4 w-4 text-amber-500" />
                <span>可能需要补充的信息：</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-sm text-muted-foreground">
                {missingInfo.map((info, index) => (
                  <li key={index}>{info}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 澄清问题 */}
          {clarificationQuestions.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">请帮助澄清：</p>
              <ul className="space-y-2">
                {clarificationQuestions.map((question, index) => (
                  <li
                    key={index}
                    className="rounded-lg border bg-background p-3 text-sm"
                  >
                    {question}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 可编辑的问题内容 */}
          <div className="space-y-2">
            <label className="text-sm font-medium">
              完善后的问题（可直接提交或修改）：
            </label>
            <Textarea
              value={clarifiedQuery}
              onChange={(e) => setClarifiedQuery(e.target.value)}
              rows={3}
              placeholder="请补充完整你的问题..."
              className="resize-none"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleCancel}>
            取消
          </Button>
          <Button onClick={handleConfirm}>
            <Send className="mr-2 h-4 w-4" />
            确认提问
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
