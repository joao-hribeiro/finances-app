import { useWindowDimensions } from 'react-native';

export interface ResponsiveState {
  width: number;
  height: number;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  columns: 1 | 2 | 3;
}

export function useResponsive(): ResponsiveState {
  const { width, height } = useWindowDimensions();
  const isMobile = width < 640;
  const isTablet = width >= 640 && width < 900;
  const isDesktop = width >= 900;
  const columns: 1 | 2 | 3 = width >= 960 ? 3 : width >= 640 ? 2 : 1;

  return { width, height, isMobile, isTablet, isDesktop, columns };
}
