import { t } from '@/i18n';
import { colors } from '@/theme';

import { BigButton } from './BigButton';

type SOSButtonProps = { onPress: () => void };

export function SOSButton({ onPress }: SOSButtonProps) {
  return (
    <BigButton
      label={t('home.sos')}
      hint={t('home.sosHint')}
      color={colors.sos}
      pressedColor={colors.sosPressed}
      size={128}
      onPress={onPress}
    />
  );
}
