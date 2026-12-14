import * as vscode from 'vscode';
import type { EndingMark } from './core/typeset';

/** 论坛模式用到的全部设置。读取与默认值只在这里写一份，命令、面板、侧边栏共用。 */
export interface TypesetSettings {
  includeHeader: boolean;
  author: string;
  site: string;
  firstIssue: boolean;
  ending: EndingMark;
  aiAssisted: boolean;
  aiRatio: number;
}

export function readSettings(): TypesetSettings {
  const cfg = vscode.workspace.getConfiguration('novelTypeset');
  return {
    includeHeader: cfg.get<boolean>('includeHeader', true),
    author: cfg.get<string>('author', ''),
    site: cfg.get<string>('site', ''),
    firstIssue: cfg.get<boolean>('firstIssue', true),
    ending: cfg.get<EndingMark>('ending', 'none'),
    aiAssisted: cfg.get<boolean>('aiAssisted', false),
    aiRatio: cfg.get<number>('aiRatio', 100),
  };
}
