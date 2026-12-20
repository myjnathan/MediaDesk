// Miniatures illustrate composition choices. No sample is saved until selected.
export function ExampleArt({scene}:{scene:number}){
  return <svg className="example-art" viewBox="0 0 180 86" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="180" height="86" fill="var(--sky)"/>
    {scene===0?<><circle cx="120" cy="29" r="15" fill="var(--sun)"/>
      <path fill="var(--ridge)" d="M0 62Q39 36 96 59T180 52V86H0Z"/>
      <path fill="var(--pine)" d="M0 83Q92 76 130 60T180 57V86H0Z"/>
      <path stroke="white" strokeOpacity=".85" strokeDasharray="3 3" fill="none" d="M60 0v86M120 0v86M0 29h180M0 57h180"/>
    </>:scene===1?<><path fill="var(--ridge)" d="M0 64h180v22H0z"/>
      <path fill="var(--pine)" d="M35 65h28l-7 5H40zM46 40v23H34z"/>
      <path fill="white" d="M49 35v28h15z"/>
      <path stroke="var(--pine)" fill="none" d="M122 26q4-1 6 3q2-4 6-3m5-9q3 0 4 2q2-3 5-2M22 75h32m-2 4h17"/>
    </>:<><path fill="var(--ridge)" d="M0 36h22v-8h14v25h32V40h16v-5h19v23h28V31h27v16h22v39H0z"/>
      <path stroke="white" strokeOpacity=".72" d="M10 15l-4 11m17 13-4 11m20-43-4 11m22 4-4 11m21 21-4 11m12-57-4 11m22-2-4 11m20-23-4 11m29 13-4 11m20-32-4 11m18 19-4 11"/>
      <path fill="var(--pine)" d="M0 70h180v16H0zM112 52h5l5 19h-16z"/>
      <path stroke="var(--pine)" strokeWidth="2" d="M114 30v32"/>
      <path fill="var(--sun)" d="M90 48a24 17 0 0 1 48 0z"/>
    </>}
  </svg>
}
