package fr.undeadz.utilitaires;

import fr.undeadz.utilitaires.client.ClientInit;
import net.minecraftforge.api.distmarker.Dist;
import net.minecraftforge.fml.DistExecutor;
import net.minecraftforge.fml.common.Mod;

@Mod("utilrendu")
public class UtilitairesRendu {
    public UtilitairesRendu() {
        DistExecutor.unsafeRunWhenOn(Dist.CLIENT, () -> ClientInit::init);
    }
}
