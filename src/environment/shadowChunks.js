import { ShaderChunk } from 'three';

/**
 * Sombra do sol em dois alcances. O primeiro mapa cobre ±35 m em volta do jogador, nítido, refeito a cada quadro; o segundo
 * cobre ±130 m só com o cenário e é refeito de vez em quando (Lighting.js). No shader, a segunda luz não ilumina nada: só
 * empresta o mapa dela para a primeira, que passa de um para o outro numa faixa e some aos poucos no fim.
 * Só vale na cena do jogo (as outras têm no máximo uma luz direcional com sombra).
 */
const FAR_LOOKUP = `
	#if NUM_DIR_LIGHT_SHADOWS == 2

		/** 1 fora da caixa do mapa, com uma passagem suave de w (fração da caixa) antes da borda. */
		float shadowEdge( vec4 c, float w ) {
			vec2 d = abs( c.xy - 0.5 );
			return smoothstep( 0.5 - w, 0.497, max( d.x, d.y ) );
		}

		/** Quatro amostras com mistura bilinear: de longe basta, e custa um quarto da sombra de perto. */
		float farShadow( sampler2D map, vec2 size, float bias, vec4 c ) {
			vec2 t = 1.0 / size, f = fract( c.xy * size + 0.5 ), uv = c.xy + ( 0.5 - f ) * t - 0.5 * t;
			float z = c.z + bias;
			return mix( mix( texture2DCompare( map, uv, z ), texture2DCompare( map, uv + vec2( t.x, 0.0 ), z ), f.x ),
				mix( texture2DCompare( map, uv + vec2( 0.0, t.y ), z ), texture2DCompare( map, uv + t, z ), f.x ), f.y );
		}

		float sunShadow() {
			float edge = shadowEdge( vDirectionalShadowCoord[ 0 ], 0.07 ), s = 1.0;
			if ( edge < 1.0 ) s = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
			if ( edge > 0.0 ) {
				float fade = shadowEdge( vDirectionalShadowCoord[ 1 ], 0.12 ), f = 1.0;
				if ( fade < 1.0 && vDirectionalShadowCoord[ 1 ].z < 1.0 ) f = mix( farShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowBias, vDirectionalShadowCoord[ 1 ] ), 1.0, fade );
				s = mix( s, f, edge );
			}
			return s;
		}

	#endif

#endif
`;

/** Troca os trechos do Three.js (uma vez, antes de qualquer material ser compilado). */
export function installSunShadows() {
  if (ShaderChunk.sunShadows) return;
  ShaderChunk.sunShadows = true;
  // superfícies bem foscas: o reflexo do céu já é quase a própria luz ambiente, então uma leitura do mapa do céu serve às duas
  const ibl = ShaderChunk.lights_fragment_maps, mirror = 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );';
  if (ibl.includes(mirror)) ShaderChunk.lights_fragment_maps = ibl.replace(mirror, `if ( material.roughness > 0.84 ) radiance += iblIrradiance * RECIPROCAL_PI;
		else ${mirror}`);
  const pars = ShaderChunk.shadowmap_pars_fragment, end = pars.lastIndexOf('#endif');
  ShaderChunk.shadowmap_pars_fragment = pars.slice(0, end) + FAR_LOOKUP + pars.slice(end + '#endif'.length);
  const from = ShaderChunk.lights_fragment_begin, at = from.indexOf('DirectionalLight directionalLight;');
  let sun = from.slice(at);
  const line = /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \][^;]*;/;
  if (!line.test(sun)) return void console.warn('sombra do sol: o trecho do Three.js mudou, fica só a sombra de perto');
  sun = sun.replace(line, m => `#if NUM_DIR_LIGHT_SHADOWS == 2
			directLight.color *= receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ? sunShadow() : 1.0;   // (de costas para o sol nem consulta o mapa)
		#else
			${m}
		#endif`)
    .replace('directionalLight = directionalLights[ i ];', '#if NUM_DIR_LIGHT_SHADOWS != 2 || UNROLLED_LOOP_INDEX == 0\n\t\tdirectionalLight = directionalLights[ i ];')
    .replace(/(RE_Direct\( directLight[^;]*;)/, '$1\n\t\t#endif');
  ShaderChunk.lights_fragment_begin = from.slice(0, at) + sun;
}
