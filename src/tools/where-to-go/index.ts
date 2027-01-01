import { PiMountains } from 'react-icons/pi'
import { defineTool } from '../defineTool'
import { WhereToGoOverlay } from './Overlay'

export const whereToGoTool = defineTool({
  id: 'where-to-go',
  title: 'Where to go',
  icon: PiMountains,
  Overlay: WhereToGoOverlay,
  cursor: false,
})
