import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  Loader2,
  Search,
} from 'lucide-react';
import type { LocalBuildFile } from '../types/pob';

interface LocalBuildsTreeProps {
  files: LocalBuildFile[];
  activeSource?: string;
  showImport: boolean;
  loadingLocalPath: string | null;
  onSelectFile: (relativePath: string) => void;
}

interface FolderNode {
  name: string;
  fullPath: string;
  folders: FolderNode[];
  files: LocalBuildFile[];
  totalFiles: number;
}

function compareFolderNames(a: string, b: string): number {
  const versionRegex = /^\d+(?:\.\d+)+$/;
  const aIsVer = versionRegex.test(a);
  const bIsVer = versionRegex.test(b);

  // Put PoE league/patch folders (e.g., 3.30, 3.29, 3.28) first in descending order (newest on top)
  if (aIsVer && bIsVer) {
    const aParts = a.split('.').map(Number);
    const bParts = b.split('.').map(Number);
    const maxLen = Math.max(aParts.length, bParts.length);
    for (let i = 0; i < maxLen; i++) {
      const diff = (bParts[i] || 0) - (aParts[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }
  if (aIsVer) return -1;
  if (bIsVer) return 1;
  return a.localeCompare(b, 'ru', { numeric: true, sensitivity: 'base' });
}

function buildFolderTree(files: LocalBuildFile[]): FolderNode {
  const root: FolderNode = {
    name: '',
    fullPath: '',
    folders: [],
    files: [],
    totalFiles: 0,
  };

  const folderMap = new Map<string, FolderNode>();
  folderMap.set('', root);

  for (const file of files) {
    const normalized = file.relativePath.replace(/\\/g, '/');
    const parts = normalized.split('/').filter(Boolean);
    if (parts.length <= 1) {
      root.files.push(file);
      continue;
    }

    let parent = root;
    let currentPath = '';
    for (let i = 0; i < parts.length - 1; i++) {
      const segment = parts[i];
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      let folder = folderMap.get(currentPath);
      if (!folder) {
        folder = {
          name: segment,
          fullPath: currentPath,
          folders: [],
          files: [],
          totalFiles: 0,
        };
        folderMap.set(currentPath, folder);
        parent.folders.push(folder);
      }
      parent = folder;
    }

    parent.files.push(file);
  }

  const finalize = (node: FolderNode): number => {
    node.folders.sort((a, b) => compareFolderNames(a.name, b.name));
    node.files.sort(
      (a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime()
    );
    let count = node.files.length;
    for (const child of node.folders) {
      count += finalize(child);
    }
    node.totalFiles = count;
    return count;
  };

  finalize(root);
  return root;
}

function getShortBuildName(file: LocalBuildFile): string {
  const base = file.fileName || file.relativePath.split('/').pop() || file.displayName;
  return base.replace(/\.xml$/i, '');
}

function getParentFolderPaths(relativePath: string): string[] {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  const paths: string[] = [];
  let acc = '';
  for (let i = 0; i < parts.length - 1; i++) {
    acc = acc ? `${acc}/${parts[i]}` : parts[i];
    paths.push(acc);
  }
  return paths;
}

export function LocalBuildsTree({
  files,
  activeSource,
  showImport,
  loadingLocalPath,
  onSelectFile,
}: LocalBuildsTreeProps) {
  const [filter, setFilter] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [initializedDefault, setInitializedDefault] = useState(false);

  const normalizedQuery = filter.trim().toLowerCase();

  const filteredFiles = useMemo(() => {
    if (!normalizedQuery) return files;
    return files.filter(
      (f) =>
        f.displayName.toLowerCase().includes(normalizedQuery) ||
        f.relativePath.toLowerCase().includes(normalizedQuery)
    );
  }, [files, normalizedQuery]);

  const tree = useMemo(() => buildFolderTree(filteredFiles), [filteredFiles]);

  // Expand the folder of the currently active build, or default to expanding the newest top folder (e.g. 3.30)
  useEffect(() => {
    if (activeSource?.startsWith('PoB · ')) {
      const rel = activeSource.slice('PoB · '.length);
      const parents = getParentFolderPaths(rel);
      if (parents.length > 0) {
        setExpandedFolders((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const p of parents) {
            if (!next[p]) {
              next[p] = true;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
        setInitializedDefault(true);
        return;
      }
    }

    if (!initializedDefault && tree.folders.length > 0) {
      const firstFolder = tree.folders[0].fullPath;
      setExpandedFolders((prev) => ({ ...prev, [firstFolder]: true }));
      setInitializedDefault(true);
    }
  }, [activeSource, initializedDefault, tree.folders]);

  const toggleFolder = (fullPath: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [fullPath]: !prev[fullPath],
    }));
  };

  const FILE_INDENT = ['pl-2.5', 'pl-6', 'pl-9', 'pl-12', 'pl-14'];
  const FOLDER_INDENT = ['pl-1.5', 'pl-5', 'pl-8', 'pl-11', 'pl-14'];

  const renderFileButton = (file: LocalBuildFile, depth: number) => {
    const isCurrent = !showImport && activeSource === `PoB · ${file.relativePath}`;
    const isLoading = loadingLocalPath === file.relativePath;
    const shortName = getShortBuildName(file);
    const indentClass = FILE_INDENT[Math.min(depth, FILE_INDENT.length - 1)];

    return (
      <button
        key={file.relativePath}
        type="button"
        disabled={isLoading}
        onClick={() => onSelectFile(file.relativePath)}
        className={`w-full flex items-center gap-2 ${indentClass} pr-2.5 py-1.5 rounded-lg text-xs transition-colors text-left cursor-pointer ${
          isCurrent
            ? 'bg-[#181E2B] text-[#F2D399]'
            : 'text-[#9FA7B7] hover:bg-[#141821] hover:text-[#E6E2D8]'
        }`}
        title={file.relativePath}
      >
        {isLoading ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54] shrink-0" />
        ) : (
          <FileCode2
            className={`w-3.5 h-3.5 shrink-0 ${
              isCurrent ? 'text-[#C89B54]' : 'text-[#5C6578]'
            }`}
          />
        )}
        <span className="truncate">{isLoading ? 'Загрузка...' : shortName}</span>
      </button>
    );
  };

  const renderFolder = (folder: FolderNode, depth: number) => {
    const isOpen = normalizedQuery.length > 0 || Boolean(expandedFolders[folder.fullPath]);
    const indentClass = FOLDER_INDENT[Math.min(depth, FOLDER_INDENT.length - 1)];

    return (
      <div key={folder.fullPath} className="space-y-0.5">
        <button
          type="button"
          onClick={() => toggleFolder(folder.fullPath)}
          className={`w-full flex items-center justify-between gap-2 ${indentClass} pr-2.5 py-1.5 rounded-lg text-xs font-medium text-[#D5CFC2] hover:bg-[#141821] hover:text-[#F5EFE2] transition-colors cursor-pointer`}
          title={folder.fullPath}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-[#788092] shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[#788092] shrink-0" />
            )}
            {isOpen ? (
              <FolderOpen className="w-3.5 h-3.5 text-[#D9AD66] shrink-0" />
            ) : (
              <Folder className="w-3.5 h-3.5 text-[#C89B54] shrink-0" />
            )}
            <span className="truncate">{folder.name}</span>
          </span>
          <span className="text-[10px] font-mono tabular-nums text-[#6F788A] shrink-0">
            {folder.totalFiles}
          </span>
        </button>

        {isOpen && (
          <div className="space-y-0.5">
            {folder.folders.map((sub) => renderFolder(sub, depth + 1))}
            {folder.files.map((file) => renderFileButton(file, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-1.5">
      {files.length > 8 && (
        <div className="relative px-1">
          <Search className="w-3 h-3 text-[#636C7E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Поиск билда..."
            className="w-full rounded-md border border-[#1E2430] bg-[#0B0D11] pl-7 pr-2 py-1 text-[11px] text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54]"
          />
        </div>
      )}

      {filteredFiles.length === 0 ? (
        <div className="px-2 py-1.5 text-[11px] text-[#6B7384]">
          По запросу «{filter}» ничего не найдено.
        </div>
      ) : (
        <div className="space-y-0.5">
          {tree.folders.map((folder) => renderFolder(folder, 0))}
          {tree.files.length > 0 && tree.folders.length > 0 && (
            <div className="my-1.5 border-t border-[#181D27]" />
          )}
          {tree.files.map((file) => renderFileButton(file, 0))}
        </div>
      )}
    </div>
  );
}
