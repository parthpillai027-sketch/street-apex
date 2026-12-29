export const NOISE = /* glsl */ `
float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }
`;

/** The sky photo in a view direction; shared by the dome, the reflections and the sea. blur is a mip level. */
export const SKY = /* glsl */ `
uniform vec3 uSunDir,uSun,uHorizon; uniform sampler2D uSky; uniform float uSkyTurn,uSkyGain,uSkyCap;
vec3 skyColor(vec3 d,float blur){
  // Below the horizon the photo is mirrored, as calm water would
  d.y=max(abs(d.y),.004);
  d=normalize(d);
  vec2 uv=vec2(atan(d.z,d.x)*.15915494+.5+uSkyTurn,asin(d.y)*.31830989+.5);
  vec3 c=textureLod(uSky,uv,blur).rgb*uSkyGain;
  // Rolls off towards the cap, so a glow in the photo cannot light up a night that should have none
  float l=max(c.r,max(c.g,c.b)); return c/(1.+l/uSkyCap);
}
`;
