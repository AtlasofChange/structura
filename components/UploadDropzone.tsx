import React, { useCallback, useState } from 'react';
import { UploadCloud, FileType, AlertCircle } from 'lucide-react';

interface UploadDropzoneProps {
  onFileAccepted: (file: File) => void;
}

const UploadDropzone: React.FC<UploadDropzoneProps> = ({ onFileAccepted }) => {
  const [isDragActive, setIsDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
  }, []);

  const validateAndAccept = useCallback((file: File) => {
    setError(null);
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext !== 'glb' && ext !== 'gltf') {
      setError('Invalid file type. Please upload a .GLB or .GLTF file.');
      return;
    }
    onFileAccepted(file);
  }, [onFileAccepted]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      validateAndAccept(e.dataTransfer.files[0]);
    }
  }, [validateAndAccept]);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      validateAndAccept(e.target.files[0]);
    }
  }, [validateAndAccept]);

  return (
    <div className="w-full">
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`
          relative group cursor-pointer
          border-2 border-dashed rounded-3xl p-16
          flex flex-col items-center justify-center text-center
          transition-all duration-300 ease-in-out
          ${isDragActive 
            ? 'border-indigo-500 bg-indigo-50/50 scale-[1.01]' 
            : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50/30'
          }
          shadow-sm
        `}
      >
        <input
          type="file"
          accept=".glb,.gltf"
          onChange={handleFileInput}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
        />
        
        <div className={`
          p-6 rounded-2xl mb-6 transition-all duration-300
          ${isDragActive ? 'bg-indigo-600 text-white shadow-xl shadow-indigo-200' : 'bg-slate-100 text-slate-400 group-hover:text-indigo-600 group-hover:bg-indigo-50'}
        `}>
          <UploadCloud size={40} />
        </div>

        <h3 className="text-2xl font-bold text-slate-900 mb-2">
          {isDragActive ? 'Drop file to upload' : 'Click or drag file here'}
        </h3>
        <p className="text-slate-500 text-base max-w-xs mx-auto mb-8">
          Upload 3D models up to 100MB. 
          <br/>
          GLB or GLTF format supported.
        </p>

        <div className="flex items-center gap-2 text-xs font-bold text-slate-400 bg-slate-50 px-4 py-2 rounded-full border border-slate-100">
           <FileType size={14} className="text-slate-500" />
           <span className="uppercase tracking-widest">GLB Compatible</span>
        </div>
      </div>

      {error && (
        <div className="mt-6 p-4 bg-red-50 border border-red-100 rounded-xl flex items-center gap-3 text-red-600 text-sm font-medium animate-in fade-in slide-in-from-top-2">
          <AlertCircle size={18} />
          {error}
        </div>
      )}
    </div>
  );
};

export default UploadDropzone;