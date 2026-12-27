import {
 Undo2,Redo2,Plus,Save,ChevronDown,ChevronUp,ChevronRight,ChevronLeft,FilePlus2,SlidersHorizontal,FolderOpen,
 Upload,Download,FileDown,Image,Library,Boxes,Box,ScanFace,Eye,EyeOff,Scissors,Shirt,Layers,Footprints,Gem,
 X,SunMedium,Expand,Camera,Grid3X3,Focus,Move3d,RotateCcw,ZoomIn,RefreshCw,Orbit,Mouse,ArrowRight,
 Check,CircleCheck,Circle,TriangleAlert,Info,History,Copy,Trash2,FileJson,FileImage,FileBox,PackageOpen,Package,
 SquareStack,Settings,Settings2,SlidersVertical,Blend,Palette,Component,Bone,PanelLeft,PanelRight,PanelLeftClose,PanelRightClose,PanelRightOpen,
 Monitor,Frame,HardDrive,Clock3,Search,Link2,Unlink2,Lock,ShieldCheck,CircleDashed,Ellipsis,FileText,FileInput,
 ArrowLeft,CircleHelp,Music2,Play,Pause,Square,View,Cuboid,Braces,MoveHorizontal,Rotate3d,Scaling,ArrowUpRight,Archive,
 ListChecks,Triangle,Workflow,FolderPlus,FileUp,Lightbulb,Minus,ArrowLeftRight,Group,CirclePlus,
 ClipboardList,Shrink,BadgeCheck,Droplets,File,LayoutGrid,ImagePlus,ImageDown,ScanEye,Gauge,RefreshCcw,Pencil,
 Maximize,Minimize,Move,MousePointer2,Grab,Crosshair,CircleStop,CirclePlay,Database,PanelTop,Scan,FileStack
} from 'lucide';
const icons={
 Undo2,Redo2,Plus,Save,ChevronDown,ChevronUp,ChevronRight,ChevronLeft,FilePlus2,SlidersHorizontal,FolderOpen,
 Upload,Download,FileDown,Image,Library,Boxes,Box,ScanFace,Eye,EyeOff,Scissors,Shirt,Layers,Footprints,Gem,
 X,SunMedium,Expand,Camera,Grid3X3,Focus,Move3d,RotateCcw,ZoomIn,RefreshCw,Orbit,Mouse,ArrowRight,Check,
 CircleCheck,Circle,TriangleAlert,Info,History,Copy,Trash2,FileJson,FileImage,FileBox,PackageOpen,Package,
 SquareStack,Settings,Settings2,SlidersVertical,Blend,Palette,Component,Bone,PanelLeft,PanelRight,PanelLeftClose,PanelRightClose,PanelRightOpen,
 Monitor,Frame,HardDrive,Clock3,Search,Link2,Unlink2,Lock,ShieldCheck,CircleDashed,Ellipsis,FileText,FileInput,
 ArrowLeft,CircleHelp,Music2,Play,Pause,Square,View,Cuboid,Braces,MoveHorizontal,Rotate3d,Scaling,ArrowUpRight,Archive,
 ListChecks,Triangle,Workflow,FolderPlus,FileUp,Lightbulb,Minus,ArrowLeftRight,Group,CirclePlus,
 ClipboardList,Shrink,BadgeCheck,Droplets,File,LayoutGrid,ImagePlus,ImageDown,ScanEye,Gauge,RefreshCcw,Pencil,
 Maximize,Minimize,Move,MousePointer2,Grab,Crosshair,CircleStop,CirclePlay,Database,PanelTop,Scan,FileStack
};
export const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function icon(key,size=17){
 const [,attrs,children]=icons[key]||icons.Circle;
 const attributes=obj=>Object.entries(obj).map(([k,v])=>k+'="'+v+'"').join(' ');
 return '<svg aria-hidden="true" class="ico" '+attributes({...attrs,width:size,height:size,'stroke-width':1.75})+'>'+
 children.map(([tag,opts])=>'<'+tag+' '+attributes(opts)+'/>').join('')+'</svg>'
}
export function fillIcons(root=document){root.querySelectorAll('[data-icon]').forEach(n=>{n.outerHTML=icon(n.dataset.icon,Number(n.dataset.size)||17)})}
