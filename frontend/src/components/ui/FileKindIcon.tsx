import React from 'react'
import {
  FileArchive,
  FileCode2,
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  Music,
  File as GenericFileIcon,
} from 'lucide-react'
import type { FileKind } from '../../lib/fileType'

interface FileKindIconProps {
  kind: FileKind
  className?: string
}

export const FileKindIcon: React.FC<FileKindIconProps> = ({ kind, className = 'h-5 w-5' }) => {
  switch (kind) {
    case 'image':
      return <ImageIcon className={className} />
    case 'html':
      return <Globe className={className} />
    case 'pdf':
      return <FileText className={className} />
    case 'code':
      return <FileCode2 className={className} />
    case 'video':
      return <Film className={className} />
    case 'audio':
      return <Music className={className} />
    case 'archive':
      return <FileArchive className={className} />
    case 'file':
    default:
      return <GenericFileIcon className={className} />
  }
}
