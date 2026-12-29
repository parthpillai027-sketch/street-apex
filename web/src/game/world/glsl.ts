export const NOISE = /* glsl */ `
float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }
`;

/** Sky colour for a view direction; shared by the dome and the sea. */
export const SKY = /* glsl */ `
uniform vec3 uSunDir,uSun,uZenith,uMid,uHorizon;
vec3 skyColor(vec3 d){
  float h=max(d.y,0.);
  vec3 c=mix(uHorizon,uMid,smoothstep(0.,.2,h));
  c=mix(c,uZenith,smoothstep(.1,.62,h));
  float s=max(dot(d,normalize(uSunDir)),0.);
  // Away from the sun the horizon cools off.
  float side=dot(normalize(d.xz+1e-4),normalize(uSunDir.xz))*.5+.5;
  c=mix(c,mix(uMid,uZenith,.45),(1.-side)*(1.-smoothstep(0.,.35,h))*.65);
  c+=uSun*(pow(s,6.)*.22+pow(s,60.)*.35);
  return c;
}
`;
