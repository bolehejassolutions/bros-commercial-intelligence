import type {Metadata} from 'next';
export const metadata:Metadata={
 icons:{icon:[{url:'/bros-demand-icon-v2-32.png',type:'image/png',sizes:'32x32'}],apple:[{url:'/bros-demand-touch-v2-180.png',sizes:'180x180'}]},
};
export default function DemandLayout({children}:{children:React.ReactNode}){return children;}