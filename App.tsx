import React, { useState, useCallback } from 'react';
import { UploadedFile } from './types';
import Header from './components/Header';
import UploadDropzone from './components/UploadDropzone';
import Viewer3D from './components/Viewer3D';
import { Layers, Box, Info } from 'lucide-react';

const App: React.FC = () => {
  const [uploadedFile, setUploadedFile] = useState<UploadedFile | null>(null);

  const handleFileUpload = useCallback((file: File) => {
    const url = URL.createObjectURL(file);
    setUploadedFile({
      name: file.name,
      size: file.size,
      lastModified: file.lastModified,
      url: url,
    });
  }, []);

  const handleReset = useCallback(() => {
    if (uploadedFile) {
      URL.revokeObjectURL(uploadedFile.url);
    }
    setUploadedFile(null);
  }, [uploadedFile]);

  return (
    <div className="flex flex-col h-screen bg-slate-50 text-slate-900 overflow-hidden">
      <Header />
      
      <main className="flex-1 flex flex-col relative overflow-hidden">
        {!uploadedFile ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 animate-fade-in">
            <div className="max-w-2xl w-full">
              <div className="text-center mb-10">
                <div className="inline-flex items-center justify-center p-4 bg-indigo-50 rounded-2xl mb-6 shadow-sm border border-indigo-100">
                  <Box className="w-12 h-12 text-indigo-600" />
                </div>
                <h1 className="text-4xl font-bold mb-4 tracking-tight text-slate-900">
                  Architectural Visualization
                </h1>
                <p className="text-slate-500 text-lg max-w-md mx-auto leading-relaxed">
                  Upload your .GLB files to analyze heights, structure, and generate 2D floor plate slices.
                </p>
              </div>

              <UploadDropzone onFileAccepted={handleFileUpload} />

              <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6 text-center">
                <div className="p-6 rounded-xl bg-white border border-slate-200 shadow-sm transition-shadow hover:shadow-md">
                  <div className="bg-blue-50 w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Box size={24} className="text-blue-600" />
                  </div>
                  <h3 className="font-semibold text-slate-800">Interactive 3D</h3>
                  <p className="text-sm text-slate-500 mt-2">Pan, zoom, and rotate around your architectural models with studio lighting.</p>
                </div>
                <div className="p-6 rounded-xl bg-white border border-slate-200 shadow-sm transition-shadow hover:shadow-md">
                  <div className="bg-purple-50 w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Layers size={24} className="text-purple-600" />
                  </div>
                  <h3 className="font-semibold text-slate-800">Floor Slicing</h3>
                  <p className="text-sm text-slate-500 mt-2">Generate precise 2D plan outlines at defined floor heights automatically.</p>
                </div>
                <div className="p-6 rounded-xl bg-white border border-slate-200 shadow-sm transition-shadow hover:shadow-md">
                  <div className="bg-emerald-50 w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Info size={24} className="text-emerald-600" />
                  </div>
                  <h3 className="font-semibold text-slate-800">Format Support</h3>
                  <p className="text-sm text-slate-500 mt-2">Optimized for GLB/GLTF binary files for better reliability and speed.</p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <Viewer3D file={uploadedFile} onReset={handleReset} />
        )}
      </main>
    </div>
  );
};

export default App;