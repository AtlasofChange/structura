import React from 'react';

const Spinner: React.FC = () => {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-slate-50/80 backdrop-blur-sm z-50">
      <div className="flex flex-col items-center gap-6">
        <div className="relative w-20 h-20">
          <div className="absolute inset-0 rounded-full border-[6px] border-slate-200"></div>
          <div className="absolute inset-0 rounded-full border-[6px] border-indigo-600 border-t-transparent animate-spin"></div>
        </div>
        <div className="text-center">
          <p className="text-slate-900 font-bold text-lg mb-1">Optimizing Scene</p>
          <p className="text-slate-500 text-sm animate-pulse">Processing complex geometry...</p>
        </div>
      </div>
    </div>
  );
};

export default Spinner;