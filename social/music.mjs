import { check } from './db.mjs'

export const validId = id => typeof id === 'string' && /^[a-zA-Z0-9]{22}$/.test(id)
export function parseLink(value) {
  const match = String(value).trim().match(/^(?:https:\/\/open\.spotify\.com\/(?:intl-[\w-]+\/)?(playlist|track)\/|spotify:(playlist|track):)([a-zA-Z0-9]{22})\/?(?:[?#]\S*)?$/)
  check(match, 'Pega un enlace de open.spotify.com a una canción o playlist.')
  return {kind:match[1] || match[2], id:match[3]}
}
export function cleanTracks(items) {
  const seen = new Set()
  return items.filter(x=>validId(x?.id) && x.title && !seen.has(x.id) && seen.add(x.id)).slice(0,200)
    .map(t=>({id:t.id, title:String(t.title).slice(0,140),artist:String(t.artist || '').slice(0,140)}))
}
export async function readJson(url,options={},request=fetch) {
  const response = await request(url,{signal:AbortSignal.timeout(12000),redirect:'error',...options})
  if (!response.ok) throw Object.assign(new Error('upstream'), {upstream:response.status})
  return response.json()
}
export async function trackInfo(id,request) {
  check(validId(id),'Enlace no válido.')
  const data = await readJson('https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F'+id,{},request)
  check(data.title,'Spotify no devolvió el nombre de la canción.')
  return cleanTracks([{id,title:data.title,artist:data.author_name}])[0]
}
export async function playlistItems(id,access,request) {
  check(validId(id),'Enlace no válido.')
  const tracks=[]
  // Only follow numeric offsets on the official API. Never forward credentials to a "next" URL.
  for(let offset=0;offset<200;offset+=50) {
    const url=`https://api.spotify.com/v1/playlists/${id}/items?limit=50&offset=${offset}`
    const {items,next}=await readJson(url,{headers:{Authorization:'Bearer '+access}},request)
    for (const row of items || []) {
      const t = row?.item || row?.track
      if (!t || t.type !== 'track' || t.is_local || t.is_playable === false) continue
      tracks.push({id:t.id,title:t.name,artist:t.artists?.map(a=>a.name).join(', ')})
    }
    if (!next) break
  }
  const result=cleanTracks(tracks)
  check(result.length,'No encontré canciones disponibles.')
  return result
}

