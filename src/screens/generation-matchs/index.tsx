import {
  initInterstitial,
  onAdClosed,
  onAdError,
  onAdLoaded,
  showInterstitialAd,
} from '@/components/adMob/AdMobGenerationTournoiInterstitiel';
import Loading from '@/components/Loading';
import { VStack } from '@/components/ui/vstack';
import { useJoueursPreparationTournois } from '@/repositories/joueursPreparationTournois/useJoueursPreparationTournois';
import { usePreparationTournoi } from '@/repositories/preparationTournoi/usePreparationTournoi';
import { useTerrainsPreparationTournois } from '@/repositories/terrainsPreparationTournois/useTerrainsPreparationTournois';
import { setActualTournoi } from '@/repositories/tournois/tournoisActions';
import { useActualTournoi } from '@/repositories/tournois/useActualTournoi';
import { ModeCreationEquipes } from '@/types/enums/modeCreationEquipes';
import { ModeTournoi } from '@/types/enums/modeTournoi';
import { TypeEquipes } from '@/types/enums/typeEquipes';
import { TypeTournoi } from '@/types/enums/typeTournoi';
import { JoueurModel } from '@/types/interfaces/joueurModel';
import { MatchGeneration } from '@/types/interfaces/match-generation';
import { PreparationTournoiModel } from '@/types/interfaces/preparationTournoiModel';
import { screenStackNameType } from '@/types/types/searchParams';
import { generationMelee } from '@/utils/generations/tournoi-melee';
import { generationChampionnat } from '@utils/generations/championnat';
import { generationCoupe } from '@utils/generations/coupe';
import {
  attributionEquipes,
  uniqueValueArrayRandOrder,
} from '@utils/generations/generation';
import { generationMultiChances } from '@utils/generations/multiChances';
import { generationDoublettes } from '@utils/generations/tournoiDoublettes';
import { generationTeteATete } from '@utils/generations/tournoiTeteATete';
import { generationTriplettes } from '@utils/generations/tournoiTriplettes';
import { resetNavigationTo } from '@/navigation/resetNavigation';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import GenerationLoading from './components/GenerationLoading';
import {
  addMatchs,
  addTournoi,
  clearPreparationTournois,
} from './hooks/createTournoiActions';

export interface Props {
  screenStackName: screenStackNameType;
}

const GenerationMatchs: React.FC<Props> = ({ screenStackName }) => {
  const router = useRouter();

  const { preparationTournoi } = usePreparationTournoi();
  const { joueursPreparationTournois } = useJoueursPreparationTournois();
  const { terrains } = useTerrainsPreparationTournois();
  const { actualTournoi } = useActualTournoi();

  const [isLoading, setIsLoading] = useState(true);
  const [isGenerationEnd, setIsGenerationEnd] = useState(false);
  const [isGenerationSuccess, setIsGenerationSuccess] = useState(true);
  const [erreurSpeciaux, setErreurSpeciaux] = useState(false);
  const [erreurMemesEquipes, setErreurMemesEquipes] = useState(false);
  const [adLoaded, setAdLoaded] = useState(false);
  const [adClosed, setAdClosed] = useState(false);

  useEffect(() => {
    let active = true;

    void initInterstitial()
      .then((started) => {
        // Premium ou plateforme sans pub : aucune annonce à attendre, on enchaîne
        // comme si la pub avait été fermée (avant, un faux Error servait de signal).
        if (active && !started) {
          setAdLoaded(false);
          setAdClosed(true);
        }
      })
      .catch((err) => {
        // Rejet de `createForAdRequest`/`load()` : sans ce catch, `adClosed`
        // resterait faux et l'écran ne naviguerait plus jamais.
        console.warn('[AdMob] init', err);
        if (active) setAdClosed(true);
      });

    const offLoaded = onAdLoaded(() => {
      setAdLoaded(true);
      setAdClosed(false);
    });

    const offError = onAdError(() => {
      setAdLoaded(false);
      setAdClosed(true);
    });

    const offClosed = onAdClosed(() => {
      setAdLoaded(false);
      setAdClosed(true);
    });

    return () => {
      active = false;
      offLoaded();
      offError();
      offClosed();
    };
  }, []);

  useEffect(() => {
    if (!isGenerationEnd) {
      return;
    }

    if (Platform.OS !== 'web' && adLoaded) {
      showInterstitialAd();
      return;
    }

    if (Platform.OS === 'web' || adClosed) {
      resetNavigationTo(router, '/tournoi');
      return;
    }
  }, [isGenerationEnd, adLoaded, adClosed, router]);

  const ajoutMatchs = useCallback(
    async (
      matchs: MatchGeneration[],
      optionsTournoi: PreparationTournoiModel,
    ) => {
      const tournoi = await addTournoi(optionsTournoi);
      await setActualTournoi(actualTournoi, tournoi.id);

      await addMatchs(matchs, tournoi.id);

      await clearPreparationTournois();
    },
    [actualTournoi],
  );

  const generation = useCallback(
    async (preparationTournoiModel: PreparationTournoiModel) => {
      //Récupération des options que l'utilisateur a modifié ou laissé par défaut
      const {
        avecTerrains,
        complement,
        memesAdversaires,
        memesEquipes,
        mode,
        modeCreationEquipes,
        nbPtVictoire,
        speciauxIncompatibles,
        typeEquipes,
        typeTournoi,
        nbTours,
      } = preparationTournoiModel;

      if (!typeEquipes || !typeTournoi) {
        throw Error(
          'typeEquipes et typeTournoi nécessaires pour générer un tournoi',
        );
      }

      let listeJoueursInscrits: JoueurModel[];
      if (
        mode === ModeTournoi.AVECEQUIPES &&
        modeCreationEquipes === ModeCreationEquipes.ALEATOIRE
      ) {
        listeJoueursInscrits = attributionEquipes(
          joueursPreparationTournois,
          typeEquipes,
        );
      } else {
        listeJoueursInscrits = joueursPreparationTournois;
      }

      let matchs: MatchGeneration[] | undefined = undefined;
      let nbMatchs: number | undefined = undefined;
      let finalNbTours = nbTours;
      let erreurMemesEquipes: boolean | undefined = undefined;
      let erreurSpeciaux: boolean | undefined = undefined;
      let echecGeneration: boolean | undefined = undefined;
      if (typeTournoi === TypeTournoi.MELEDEMELE) {
        if (typeEquipes === TypeEquipes.TETEATETE) {
          if (nbTours === undefined || memesAdversaires === undefined) {
            throw Error(
              'generationTeteATete nbTours et memesAdversaires nécessaires',
            );
          }
          ({ matchs, nbMatchs, echecGeneration } = generationTeteATete(
            listeJoueursInscrits,
            nbTours,
            memesAdversaires,
          ));
        } else if (typeEquipes === TypeEquipes.DOUBLETTE) {
          if (
            nbTours === undefined ||
            speciauxIncompatibles === undefined ||
            memesEquipes === undefined ||
            memesAdversaires === undefined
          ) {
            throw Error(
              'generationDoublettes nbTours, speciauxIncompatibles, memesEquipes et memesAdversaires nécessaires',
            );
          }
          ({
            matchs,
            nbMatchs,
            erreurMemesEquipes,
            erreurSpeciaux,
            echecGeneration,
          } = generationDoublettes(
            listeJoueursInscrits,
            nbTours,
            complement,
            speciauxIncompatibles,
            memesEquipes,
            memesAdversaires,
          ));
        } else if (typeEquipes === TypeEquipes.TRIPLETTE) {
          if (
            nbTours === undefined ||
            speciauxIncompatibles === undefined ||
            memesEquipes === undefined ||
            memesAdversaires === undefined
          ) {
            throw Error(
              'generationTriplettes nbTours, speciauxIncompatibles, memesEquipes et memesAdversaires nécessaires',
            );
          }
          ({
            matchs,
            nbMatchs,
            erreurMemesEquipes,
            erreurSpeciaux,
            echecGeneration,
          } = generationTriplettes(
            listeJoueursInscrits,
            nbTours,
            complement,
            speciauxIncompatibles,
            memesEquipes,
            memesAdversaires,
          ));
        } else {
          echecGeneration = true;
        }
      } else if (typeTournoi === TypeTournoi.MELEE) {
        if (nbTours === undefined || memesAdversaires === undefined) {
          throw Error(
            'generationMelee nbTours et memesAdversaires nécessaires',
          );
        }
        ({ matchs, nbMatchs, echecGeneration } = generationMelee(
          listeJoueursInscrits,
          nbTours,
          typeEquipes,
          memesAdversaires,
        ));
      } else if (typeTournoi === TypeTournoi.COUPE) {
        ({
          matchs,
          nbTours: finalNbTours,
          nbMatchs,
        } = generationCoupe(typeEquipes, listeJoueursInscrits));
      } else if (typeTournoi === TypeTournoi.CHAMPIONNAT) {
        ({
          matchs,
          nbTours: finalNbTours,
          nbMatchs,
        } = generationChampionnat(typeEquipes, listeJoueursInscrits));
      } else if (typeTournoi === TypeTournoi.MULTICHANCES) {
        ({
          matchs,
          nbTours: finalNbTours,
          nbMatchs,
        } = generationMultiChances(listeJoueursInscrits, typeEquipes));
      } else {
        throw new Error('typeTournoi inconnu');
      }

      if (erreurMemesEquipes) {
        setErreurMemesEquipes(erreurMemesEquipes);
        setIsLoading(false);
        return 0;
      }
      if (erreurSpeciaux) {
        setErreurSpeciaux(erreurSpeciaux);
        setIsLoading(false);
        return 0;
      }
      if (!matchs || echecGeneration) {
        return 1;
      }

      //attributions des terrains
      if (avecTerrains) {
        let manche = matchs[0].manche;
        let arrRandIdsTerrains = uniqueValueArrayRandOrder(terrains.length);
        let terrainIndex = 0;
        for (let k = 0; k < matchs.length; k++) {
          const match = matchs[k];
          if (match.manche !== manche) {
            manche = match.manche;
            arrRandIdsTerrains = uniqueValueArrayRandOrder(terrains.length);
            terrainIndex = 0;
          }
          match.terrain = terrains[arrRandIdsTerrains[terrainIndex]];
          terrainIndex += 1;
        }
      }

      //Ajout des options du match à la fin du tableau contenant les matchs
      const tournoiOptions: PreparationTournoiModel = {
        id: '',
        nbTours: finalNbTours,
        nbMatchs: nbMatchs,
        nbPtVictoire: nbPtVictoire,
        speciauxIncompatibles: speciauxIncompatibles,
        memesEquipes: memesEquipes,
        memesAdversaires: memesAdversaires,
        typeEquipes: typeEquipes,
        complement: complement,
        typeTournoi: typeTournoi,
        avecTerrains: avecTerrains,
        mode: mode,
      };

      //Ajout dans le store
      await ajoutMatchs(matchs, tournoiOptions);

      //Désactivation de l'affichage du _displayLoading
      setIsLoading(false);
      setIsGenerationEnd(true);

      //Si génération valide alors return 2
      return 2;
    },
    [ajoutMatchs, joueursPreparationTournois, terrains],
  );

  const lanceurGeneration = useCallback(
    async (preparationTournoiModel: PreparationTournoiModel) => {
      const nbjoueurs = joueursPreparationTournois.length;
      const nbEssaisPossibles = nbjoueurs * nbjoueurs;
      let nbGenerationsRatee = 0;
      let returnType = 0;
      // 3 types de retour possible:
      // 0 si trop de personnes de type enfants ou règle pas memeEquipes impossible;
      // 1 si breaker activé
      // 2 si génération réussie
      //Tant que la génération échoue à cause du breaker alors on relancer
      while (nbGenerationsRatee < nbEssaisPossibles) {
        returnType = await generation(preparationTournoiModel);
        if (returnType === 0 || returnType === 2) {
          break;
        } else {
          nbGenerationsRatee++;
        }
      }
      //Si la génération échoue trop de fois à cause du breaker alors affichage d'un message pour indiquer de changer les options
      if (nbGenerationsRatee === nbEssaisPossibles) {
        setIsGenerationSuccess(false);
        setIsLoading(false);
      }
    },
    [generation, joueursPreparationTournois],
  );

  useEffect(() => {
    if (!preparationTournoi) {
      return;
    }

    const timer = setTimeout(async () => {
      await lanceurGeneration(preparationTournoi);
    }, 1000);

    return () => {
      clearTimeout(timer);
    };
  }, [lanceurGeneration, preparationTournoi]);

  if (!preparationTournoi || !joueursPreparationTournois.length) {
    return <Loading />;
  }

  return (
    <VStack className="flex-1 bg-custom-background">
      <VStack className="flex-1 px-10 justify-center items-center">
        <GenerationLoading
          screenStackName={screenStackName}
          isLoading={isLoading}
          isGenerationSuccess={isGenerationSuccess}
          erreurSpeciaux={erreurSpeciaux}
          erreurMemesEquipes={erreurMemesEquipes}
        />
      </VStack>
    </VStack>
  );
};

export default GenerationMatchs;
