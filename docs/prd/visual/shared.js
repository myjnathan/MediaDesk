const $=s=>document.querySelector(s)
const paths={
 craft:'m4 16 12-12q2-2 4 0t0 4L8 20l-5 1z M14 6l4 4 M13 21h8',
 library:'M4 4v16M8 4v16M12 5v15M16 4l5 16',
 knowledge:'M12 6C9 4 5 4 2 5v14q5-2 10 0 5-2 10 0V5q-5-1-10 1v13',
 tasks:'M9 4h6v4H9zM9 6H5v15h14V6h-4M8 14l3 3 5-6',
 settings:'M12 9a3 3 0 1 0 .01 0M10 2h4l.6 2.6 2.1 1.2 2.6-.6 2 3.5-2 2v2.6l2 2-2 3.5-2.6-.6-2.1 1.2L14 22h-4l-.6-2.6-2.1-1.2-2.6.6-2-3.5 2-2v-2.6l-2-2 2-3.5 2.6.6 2.1-1.2z',
 history:'M3 5v5h5 M4 10a8.6 8.6 0 1 1 1 7 M12 7v5l3 2',
 new:'M20 13v5q0 3-3 3H6q-3 0-3-3V7q0-3 3-3h5M10 12l9-9 3 3-9 9-4 1z',
 check:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M8 12l3 3 5-6',
 right:'m9 5 7 7-7 7',left:'m15 5-7 7 7 7',down:'m6 9 6 6 6-6',up:'M12 20V4m-7 7 7-7 7 7',
 plus:'M12 4v16M4 12h16',close:'m5 5 14 14M19 5 5 19',image:'M3 4h18v16H3zM4 18l6-6 4 4 3-3 4 4M16 9a1.5 1.5 0 1 1 .01 0',
 copy:'M8 8h13v13H8zM15 5V3H3v12h2',expand:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
 info:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M12 11v5M12 8v.2',
 pin:'M8 3h8l-1 7 4 5H5l4-5zM12 15v7',more:'M5 12h.1m6.9 0h.1m6.9 0h.1',
 save:'M4 3h13l4 4v14H3V3zM8 3v6h7V3M8 21v-7h8v7',
 spark:'m10 4 2.4 6.6L19 13l-6.6 2.4L10 22l-2.4-6.6L1 13l6.6-2.4zM19 2v6M16 5h6',
 x:'M3 3h5l13 18h-5zM21 3l-7.4 8M10 14l-7 7',
 heart:'M12 21 4 13C-3 5 7 0 12 7c5-7 15-2 8 6z',
 bookmark:'M5 4h14v17l-7-4-7 4z',comment:'M8 19l-5 2 1-5a9 8 0 1 1 4 3z',
 eye:'M2 12Q12 -2 22 12 12 26 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0'
}
const icon=(n,s=18)=>'<svg width="'+s+'" height="'+s+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(n==='more'?3:1.7)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[n]+'"/></svg>'
const btn=(act,label='',ic='',title='',cl='')=>'<button data-do="'+act+'" class="'+cl+'" title="'+(title||label)+'">'+(ic?icon(ic):'')+label+'</button>'
const esc=v=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const texts=[['山水之间，留白的艺术','照片里最安静的地方，有时最能留住目光。\n\n拍山水时，我会先看三处：山与山之间的雾，船头前方的水面，还有画面边缘多出来的枝叶。\n\n试着少拍一点，让目光有地方停留。','#山水摄影　#留白构图　#摄影笔记'],['The art of quiet space','Before you zoom in, look at the space around your subject.\n\nMist separates the ridges. Open water gives a boat somewhere to go. A clean edge keeps the eye from drifting out.\n\nWhat would you leave out?','#LandscapePhotography']]
