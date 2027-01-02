import { useEffect, useRef } from 'react'
import type { CommanderCardProps } from './CommanderCard3D'

export function CommanderCard2D({ playerName, commander, className = 'commander-3d', onReady, showBack, onClick }: CommanderCardProps) {
  const ready = useRef(onReady)
  useEffect(() => {
    ready.current?.()
  }, [])
  const label = commander ? `${playerName}'s commander: ${commander.name}` : `${playerName} has no commander`
  const image = (showBack && commander?.backImageUrl) || commander?.imageUrl
  return (
    <div className={className} role="img" aria-label={label} onClick={onClick}>
      {image ? <img src={image} alt="" /> : <div className="commander-3d-back" />}
    </div>
  )
}
